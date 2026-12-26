const form = document.querySelector("[data-intake-form]");
const success = document.querySelector("[data-success]");
const errorBox = document.querySelector("[data-error]");

const incomeRows = [
  ["employment", "Net employment income (after taxes)"],
  ["work_pension", "Work pensions"],
  ["gov_pension", "Gov't pensions"],
  ["child_support", "Child support"],
  ["child_benefit", "Child care benefit"],
  ["spousal_support", "Spousal support"],
  ["ei", "EI benefits"],
  ["ontario_works", "Ontario Works"],
  ["trillium", "Trillium (if received monthly)"],
  ["gross_self_employ", "Gross self-employment income"],
  ["net_self_employ", "Net self-employment income"],
  ["other", "Other income"],
];

const personalAssetRows = [
  ["pa_re1", "Real estate property 1"],
  ["pa_re2", "Real estate property 2"],
  ["pa_re3", "Real estate property 3"],
  ["pa_auto1", "Vehicle 1"],
  ["pa_auto2", "Vehicle 2"],
  ["pa_cash", "Cash"],
  ["pa_bank", "Bank account"],
  ["pa_furniture", "Furniture"],
  ["pa_insurance", "Life insurance / RRSP"],
  ["pa_securities", "Securities"],
  ["pa_rec", "Recreational vehicle"],
  ["pa_taxrefund", "Tax refund"],
  ["pa_other1", "Other"],
];

const businessAssetRows = [
  ["ba_re1", "Real estate property 1"],
  ["ba_re2", "Real estate property 2"],
  ["ba_re3", "Real estate property 3"],
  ["ba_auto1", "Vehicle 1"],
  ["ba_auto2", "Vehicle 2"],
  ["ba_cash", "Cash / bank account"],
  ["ba_furniture", "Furniture & fixtures"],
  ["ba_equipment", "Equipment / tools"],
  ["ba_inventory", "Inventory"],
  ["ba_ar", "Accounts receivable"],
  ["ba_taxrefund", "Tax refund"],
  ["ba_other1", "Other"],
];

if (form) {
  renderIncomeRows();
  renderAssetRows("personal", personalAssetRows);
  renderAssetRows("business", businessAssetRows);
  renderLiabilityRows("pl");
  renderLiabilityRows("bl");

  const panels = Array.from(form.querySelectorAll("[data-step-panel]"));
  const stepLabels = Array.from(form.querySelectorAll("[data-step-label]"));
  const stepCount = form.querySelector("[data-step-count]");
  const progressBar = form.querySelector("[data-progress-bar]");
  const previousButton = form.querySelector("[data-prev-step]");
  const nextButton = form.querySelector("[data-next-step]");
  const submitButton = form.querySelector("[data-submit-step]");
  const prefillPdfLink = form.querySelector("[data-prefill-pdf]");
  const documentInputs = Array.from(form.querySelectorAll("[data-document-input]"));
  const documentInput = documentInputs[0];
  const selectedDocuments = new Map(documentInputs.map((input) => [input.dataset.documentInput || input.id, []]));
  const documentError = form.querySelector("#supporting-documents-error");
  const editDocumentsButton = form.querySelector("[data-edit-documents]");
  const documentList = form.querySelector("[data-document-list]");
  const noDocuments = form.querySelector("[data-no-documents]");
  const documentsStep = panels.findIndex((panel) => panel.contains(documentInput));
  const submitEndpoint = getSubmitEndpoint();
  const fadeMs = 190;
  const submitButtonText = submitButton?.textContent || "Submit Intake";
  const maxSupportingFiles = 20;
  const maxSupportingBytes = 20_000_000;

  let activeStep = 0;
  let isTransitioning = false;
  let isSubmitting = false;
  let currentPdfUrl = "";
  let supportingUploadId = "";

  updateStepUi();
  calculateAll();

  previousButton?.addEventListener("click", () => {
    showStep(activeStep - 1);
  });

  nextButton?.addEventListener("click", () => {
    if (validateStep()) {
      showStep(activeStep + 1);
    }
  });

  form.querySelectorAll("[data-add-liability]").forEach((button) => {
    button.addEventListener("click", () => {
      revealLiabilityRows(button.dataset.addLiability);
    });
  });

  prefillPdfLink?.addEventListener("click", async (event) => {
    event.preventDefault();
    calculateAll();
    hideError();

    const pdfWindow = window.open("", "_blank");
    const originalText = prefillPdfLink.textContent;

    try {
      prefillPdfLink.textContent = "Preparing PDF...";
      prefillPdfLink.setAttribute("aria-busy", "true");

      const pdfBytes = await buildPrefilledPdf();
      const pdfBlob = new Blob([pdfBytes], { type: "application/pdf" });

      if (currentPdfUrl) {
        URL.revokeObjectURL(currentPdfUrl);
      }

      currentPdfUrl = URL.createObjectURL(pdfBlob);
      prefillPdfLink.href = currentPdfUrl;

      if (pdfWindow) {
        pdfWindow.location.href = currentPdfUrl;
      } else {
        window.location.href = currentPdfUrl;
      }
    } catch (error) {
      console.error("Unable to prepare prefilled PDF:", error);
      showError("We could not prepare the PDF. Please try again from a local web server.");

      if (pdfWindow) {
        pdfWindow.close();
      }
    } finally {
      prefillPdfLink.textContent = originalText;
      prefillPdfLink.removeAttribute("aria-busy");
    }
  });

  form.addEventListener("input", (event) => {
    if (event.target.matches("[data-money], input[type='radio']")) {
      calculateAll();
    }
  });

  form.addEventListener("change", calculateAll);

  documentInputs.forEach((input) => {
    input.addEventListener("change", () => {
      supportingUploadId = "";
      const selected = selectedDocuments.get(input.id);
      selected.push(...Array.from(input.files));
      input.value = "";
      updateDocumentSelection();
      validateSupportingDocuments(getSupportingDocuments().map((entry) => entry.file));
    });
  });

  editDocumentsButton?.addEventListener("click", () => {
    showStep(documentsStep, documentInput);
  });

  form.addEventListener(
    "blur",
    (event) => {
      if (event.target.matches("[data-money]") && event.target.value.trim()) {
        event.target.value = formatMoney(parseMoney(event.target.value));
      }
    },
    true
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isSubmitting || isTransitioning) {
      return;
    }

    if (activeStep !== panels.length - 1) {
      if (validateStep()) {
        showStep(activeStep + 1);
      }
      return;
    }

    if (!validateStep()) {
      return;
    }

    if (!validateAllSteps()) {
      return;
    }

    const documentEntries = getSupportingDocuments();
    const files = documentEntries.map((entry) => entry.file);
    if (!validateSupportingDocuments(files)) {
      showStep(documentsStep, documentInput);
      return;
    }

    if (!submitEndpoint) {
      showError("Submission is not configured yet. Please contact Debt Shield.");
      return;
    }

    calculateAll();
    hideError();
    setSubmitting(true);
    let returnToDocuments = false;

    try {
      const pdfBytes = await buildPrefilledPdf();
      const json = JSON.stringify(buildSubmissionPayload(pdfBytes));
      if (files.length && !supportingUploadId) {
        supportingUploadId = crypto.randomUUID();
      }
      const body = files.length ? buildMultipartSubmission(json, documentEntries, supportingUploadId) : json;

      const response = await fetch(submitEndpoint, {
        method: "POST",
        headers: files.length ? undefined : { "Content-Type": "application/json" },
        credentials: "omit",
        body,
      });

      const result = await response.json().catch(() => ({}));

      if (response.status === 413 && files.length) {
        showDocumentError("The upload is too large. Please select smaller supporting documents.");
        returnToDocuments = true;
        return;
      }

      if (result.error === "supporting_documents_sync_failed") {
        showError("We couldn’t save your supporting documents. Please try again or contact Debt Shield.");
        return;
      }

      if (files.length && String(result.error || "").startsWith("internal_email_")) {
        showError("Your documents may already be saved in our system, but the email could not be sent. Please contact Debt Shield before retrying.");
        return;
      }

      if (result.error === "invalid_supporting_documents") {
        showDocumentError("We couldn’t read those supporting documents. Please choose the files again.");
        returnToDocuments = true;
        return;
      }

      if (!response.ok || result.success === false) {
        throw new Error(result.error || "submission_failed");
      }

      showSuccess();
    } catch {
      showError("We could not submit your intake. Please try again or contact Debt Shield.");
    } finally {
      setSubmitting(false);
      if (returnToDocuments) {
        showStep(documentsStep, documentInput);
      }
    }
  });

  function showStep(nextStep, focusTarget) {
    if (
      isTransitioning ||
      isSubmitting ||
      nextStep < 0 ||
      nextStep >= panels.length
    ) {
      return;
    }
    if (nextStep === activeStep) {
      focusTarget?.focus();
      return;
    }

    isTransitioning = true;
    hideError();

    const currentPanel = panels[activeStep];
    const nextPanel = panels[nextStep];

    currentPanel.classList.add("is-fading");

    window.setTimeout(() => {
      currentPanel.hidden = true;
      currentPanel.classList.remove("is-fading");

      nextPanel.hidden = false;
      nextPanel.classList.add("is-fading");
      activeStep = nextStep;
      updateStepUi();

      window.requestAnimationFrame(() => {
        nextPanel.classList.remove("is-fading");
        form.scrollIntoView({ behavior: "smooth", block: "start" });
        focusTarget?.focus({ preventScroll: true });
        isTransitioning = false;
      });
    }, fadeMs);
  }

  function updateStepUi() {
    const totalSteps = panels.length;
    const currentPanel = panels[activeStep];
    const stepTitle = currentPanel?.dataset.stepTitle || "";

    if (stepCount) {
      stepCount.textContent = `Step ${activeStep + 1} of ${totalSteps}: ${stepTitle}`;
    }

    if (progressBar) {
      progressBar.style.width = `${((activeStep + 1) / totalSteps) * 100}%`;
    }

    stepLabels.forEach((label, index) => {
      label.classList.toggle("is-active", index === activeStep);
      label.classList.toggle("is-complete", index < activeStep);
      if (index === activeStep) {
        label.setAttribute("aria-current", "step");
      } else {
        label.removeAttribute("aria-current");
      }
    });

    if (previousButton) {
      previousButton.disabled = activeStep === 0;
    }

    if (nextButton) {
      nextButton.hidden = activeStep === totalSteps - 1;
    }

    if (submitButton) {
      submitButton.hidden = activeStep !== totalSteps - 1;
    }
  }

  function validateStep() {
    if (activeStep === documentsStep && !validateSupportingDocuments(getSupportingDocuments().map((entry) => entry.file))) {
      documentInput.focus();
      return false;
    }

    const currentPanel = panels[activeStep];
    const requiredFields = Array.from(currentPanel.querySelectorAll("[required]"));

    for (const field of requiredFields) {
      if (!field.checkValidity()) {
        reportInvalidField(field);
        return false;
      }
    }

    hideError();
    return true;
  }

  function validateAllSteps() {
    for (let index = 0; index < panels.length; index += 1) {
      const requiredFields = Array.from(panels[index].querySelectorAll("[required]"));
      const invalidField = requiredFields.find((field) => !field.checkValidity());

      if (invalidField) {
        if (index !== activeStep) {
          showStep(index);
          window.setTimeout(() => {
            reportInvalidField(invalidField);
          }, fadeMs + 40);
        } else {
          reportInvalidField(invalidField);
        }

        return false;
      }
    }

    hideError();
    return true;
  }

  function reportInvalidField(field) {
    showError("Please complete the required fields before continuing.");
    field.reportValidity();
    field.focus({ preventScroll: false });
  }

  function showError(message) {
    if (!errorBox) {
      return;
    }

    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function hideError() {
    if (!errorBox) {
      return;
    }

    errorBox.textContent = "";
    errorBox.hidden = true;
  }

  function setSubmitting(nextSubmitting) {
    isSubmitting = nextSubmitting;

    documentInputs.forEach((input) => { input.disabled = nextSubmitting; });
    form.querySelectorAll("[data-remove-document]").forEach((button) => { button.disabled = nextSubmitting; });
    if (editDocumentsButton) {
      editDocumentsButton.disabled = nextSubmitting;
    }

    if (submitButton) {
      submitButton.disabled = nextSubmitting;
      submitButton.textContent = nextSubmitting ? "Submitting..." : submitButtonText;
      submitButton.setAttribute("aria-busy", String(nextSubmitting));
    }
  }

  function showSuccess() {
    form.classList.add("is-fading");
    window.setTimeout(() => {
      form.hidden = true;
      form.classList.remove("is-fading");

      if (success) {
        success.hidden = false;
        success.classList.add("is-fading");
        window.requestAnimationFrame(() => {
          success.classList.remove("is-fading");
        });
      }
    }, fadeMs);
  }

  function buildSubmissionPayload(pdfBytes) {
    const formData = new FormData(form);
    const intake = {};

    formData.forEach((value, key) => {
      if (key === "intake_company" || key === "cf-turnstile-response") {
        return;
      }

      intake[key] = String(value || "");
    });

    return {
      source: "debtshield_intake",
      formVersion: "2026-06-29",
      submittedAt: new Date().toISOString(),
      pageUrl: window.location.href,
      turnstileToken: String(formData.get("cf-turnstile-response") || ""),
      honeypot: String(formData.get("intake_company") || ""),
      summary: {
        householdIncome: formatMoney(getMoney("inc_total_a1") + getMoney("inc_total_a2")),
        totalLiabilities: formatMoney(getMoney("pl_total") + getMoney("bl_total")),
        estimatedPosition: formatMoney(
          getMoney("as_total_net") - getMoney("pl_total") - getMoney("bl_total")
        ),
      },
      completedPdf: buildCompletedPdfPayload(pdfBytes, formData),
      intake,
    };
  }

  function revealLiabilityRows(prefix) {
    const rows = Array.from(form.querySelectorAll(`[data-liability-row="${prefix}"]`));
    const rowsToShow = rows.filter((row) => row.hidden).slice(0, 3);

    rowsToShow.forEach((row) => {
      row.hidden = false;
    });

    updateLiabilityButtons();
  }

  function updateLiabilityButtons() {
    form.querySelectorAll("[data-add-liability]").forEach((button) => {
      const prefix = button.dataset.addLiability;
      const hiddenRows = form.querySelectorAll(`[data-liability-row="${prefix}"][hidden]`);
      button.hidden = hiddenRows.length === 0;
    });
  }

  async function buildPrefilledPdf() {
    if (!window.PDFLib) {
      throw new Error("PDFLib is not loaded.");
    }

    const response = await fetch("./Intake_Form.pdf");

    if (!response.ok) {
      throw new Error(`Unable to load PDF template: ${response.status}`);
    }

    const templateBytes = await response.arrayBuffer();
    const pdfDoc = await window.PDFLib.PDFDocument.load(templateBytes);
    const pdfForm = pdfDoc.getForm();
    const payload = getPdfPayload();

    Object.entries(payload).forEach(([name, value]) => {
      fillPdfField(pdfForm, name, value);
    });

    pdfForm.updateFieldAppearances();

    return pdfDoc.save();
  }

  function getSupportingDocuments() {
    return documentInputs.flatMap((input) => {
      const item = input.closest("[data-document-item]");
      return selectedDocuments.get(input.id).map((file) => ({ file, category: item.dataset.category, label: item.dataset.categoryLabel }));
    });
  }

  function updateDocumentSelection() {
    documentInputs.forEach((input) => {
      const selected = selectedDocuments.get(input.id);
      const item = input.closest("[data-document-item]");
      item.classList.toggle("has-documents", selected.length > 0);
      item.querySelector(".document-status").textContent = selected.length ? `${selected.length} file${selected.length === 1 ? "" : "s"} selected` : "No files selected";
      const rows = selected.map((file, index) => {
        const row = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = file.name;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "upload-action";
        remove.dataset.removeDocument = "";
        remove.textContent = "Remove";
        remove.setAttribute("aria-label", `Remove ${file.name} from ${item.dataset.categoryLabel}`);
        remove.addEventListener("click", () => {
          selected.splice(index, 1);
          supportingUploadId = "";
          updateDocumentSelection();
          validateSupportingDocuments(getSupportingDocuments().map((entry) => entry.file));
        });
        row.append(name, remove);
        return row;
      });
      item.querySelector(".document-files").replaceChildren(...rows);
    });
    const entries = getSupportingDocuments();
    const items = entries.map(({ file, label }) => {
      const item = document.createElement("li");
      item.textContent = `${label}: ${file.name}`;
      return item;
    });
    documentList.replaceChildren(...items);
    documentList.hidden = entries.length === 0;
    noDocuments.hidden = entries.length > 0;
  }

  function validateSupportingDocuments(files) {
    if (files.length > maxSupportingFiles) {
      showDocumentError(`Choose up to ${maxSupportingFiles} supporting documents.`);
      return false;
    }

    if (files.reduce((total, file) => total + file.size, 0) > maxSupportingBytes) {
      showDocumentError("Supporting documents must be 20 MB or less in total.");
      return false;
    }

    showDocumentError("");
    return true;
  }

  function showDocumentError(message) {
    if (!documentInput) {
      return;
    }

    documentInput.setAttribute("aria-invalid", String(Boolean(message)));
    documentError.textContent = message;
    documentError.hidden = !message;
  }

  function buildCompletedPdfPayload(pdfBytes, formData) {
    const applicantName = String(formData.get("c1_full_name") || "client").trim();
    const safeName = applicantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);

    return {
      filename: `debt-shield-intake-${safeName || "client"}.pdf`,
      contentType: "application/pdf",
      base64: arrayBufferToBase64(pdfBytes),
    };
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const chunks = [];

    for (let index = 0; index < bytes.length; index += chunkSize) {
      const chunk = bytes.subarray(index, index + chunkSize);
      chunks.push(String.fromCharCode(...chunk));
    }

    return window.btoa(chunks.join(""));
  }
}

function buildMultipartSubmission(json, entries, uploadId) {
  const submission = new FormData();
  submission.append("submission", json);
  submission.append("uploadId", uploadId);
  for (const { file, category } of entries) {
    submission.append("supportingDocument", file, file.name);
    submission.append("documentCategory", category);
  }
  return submission;
}

function getSubmitEndpoint() {
  if (window.INTAKE_SUBMIT_ENDPOINT) {
    return window.INTAKE_SUBMIT_ENDPOINT;
  }

  if (["127.0.0.1", "localhost"].includes(window.location.hostname)) {
    return "http://127.0.0.1:8787/intake";
  }

  const metaEndpoint = document
    .querySelector('meta[name="intake-submit-endpoint"]')
    ?.getAttribute("content")
    ?.trim();

  return metaEndpoint || "";
}

function renderIncomeRows() {
  const container = document.querySelector("[data-income-rows]");

  if (!container) {
    return;
  }

  container.innerHTML = `
    <div class="entry-header">
      <span>Income source</span>
      <span>Applicant 1</span>
      <span>Applicant 2</span>
    </div>
    ${incomeRows
      .map(([key, label]) => {
        return `
          <div class="entry-row">
            <div class="entry-name">${escapeHtml(label)}</div>
            <label class="money-field">
              <span>Applicant 1</span>
              <input class="intake-input" name="inc_${key}_a1" inputmode="decimal" data-money />
            </label>
            <label class="money-field">
              <span>Applicant 2</span>
              <input class="intake-input" name="inc_${key}_a2" inputmode="decimal" data-money />
            </label>
          </div>
        `;
      })
      .join("")}
  `;
}

function renderAssetRows(type, rows) {
  const container = document.querySelector(`[data-asset-rows="${type}"]`);

  if (!container) {
    return;
  }

  container.innerHTML = `
    <div class="entry-header">
      <span>Asset</span>
      <span>Estimated value</span>
      <span>Debt owing</span>
      <span>Net</span>
    </div>
    ${rows
      .map(([key, label]) => {
        const escapedLabel = escapeHtml(label);
        const nameField =
          label === "Other"
            ? `<input class="intake-input asset-note" name="${key}_name" placeholder="Describe other asset" />`
            : `<input type="hidden" name="${key}_name" value="${escapedLabel}" />`;

        return `
          <div class="entry-row" data-asset-row="${key}">
            <div class="entry-name">
              ${escapedLabel}
              ${nameField}
            </div>
            <label class="money-field">
              <span>Estimated value</span>
              <input class="intake-input" name="${key}_value" inputmode="decimal" data-money />
            </label>
            <label class="money-field">
              <span>Debt owing</span>
              <input class="intake-input" name="${key}_debt" inputmode="decimal" data-money />
            </label>
            <div>
              <span class="mobile-field-label">Net</span>
              <output class="money-output" data-money-output="${key}_net">$0.00</output>
              <input type="hidden" name="${key}_net" data-money-hidden="${key}_net" />
            </div>
          </div>
        `;
      })
      .join("")}
  `;
}

function renderLiabilityRows(prefix) {
  const container = document.querySelector(`[data-liability-rows="${prefix}"]`);

  if (!container) {
    return;
  }

  const rows = Array.from({ length: 24 }, (_, index) => {
    const rowNumber = index + 1;
    const isHidden = rowNumber > 6 ? "hidden" : "";

    return `
      <div class="entry-row" data-liability-row="${prefix}" ${isHidden}>
        <label class="field">
          <span>Creditor ${rowNumber}</span>
          <input class="intake-input" name="${prefix}_${rowNumber}_creditor" />
        </label>
        <label class="field">
          <span>Account number</span>
          <input class="intake-input" name="${prefix}_${rowNumber}_account" />
        </label>
        <label class="money-field">
          <span>Amount</span>
          <input class="intake-input" name="${prefix}_${rowNumber}_amount" inputmode="decimal" data-money />
        </label>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="entry-header">
      <span>Creditor</span>
      <span>Account number</span>
      <span>Amount</span>
    </div>
    ${rows}
  `;
}

function calculateAll() {
  if (!form) {
    return;
  }

  syncYesNoFields();
  calculateIncome();
  calculateAssets();
  calculateLiabilities("pl");
  calculateLiabilities("bl");
  calculateReview();
}

function calculateIncome() {
  const applicant1Total = incomeRows.reduce((total, [key]) => {
    return total + getMoney(`inc_${key}_a1`);
  }, 0);

  const applicant2Total = incomeRows.reduce((total, [key]) => {
    return total + getMoney(`inc_${key}_a2`);
  }, 0);

  setMoney("inc_total_a1", applicant1Total);
  setMoney("inc_total_a2", applicant2Total);
}

function calculateAssets() {
  const personal = calculateAssetGroup(personalAssetRows, "pa");
  const business = calculateAssetGroup(businessAssetRows, "ba");

  setMoney("as_total_value", personal.value + business.value);
  setMoney("as_total_debt", personal.debt + business.debt);
  setMoney("as_total_net", personal.net + business.net);
}

function calculateAssetGroup(rows, prefix) {
  const totals = rows.reduce(
    (total, [key]) => {
      const value = getMoney(`${key}_value`);
      const debt = getMoney(`${key}_debt`);
      const net = value - debt;

      setMoney(`${key}_net`, net);

      total.value += value;
      total.debt += debt;
      total.net += net;

      return total;
    },
    { value: 0, debt: 0, net: 0 }
  );

  setMoney(`${prefix}_subtotal_value`, totals.value);
  setMoney(`${prefix}_subtotal_debt`, totals.debt);
  setMoney(`${prefix}_subtotal_net`, totals.net);

  return totals;
}

function calculateLiabilities(prefix) {
  let total = 0;

  for (let index = 1; index <= 24; index += 1) {
    total += getMoney(`${prefix}_${index}_amount`);
  }

  setMoney(`${prefix}_total`, total);
}

function calculateReview() {
  const householdIncome = getMoney("inc_total_a1") + getMoney("inc_total_a2");
  const totalLiabilities = getMoney("pl_total") + getMoney("bl_total");
  const estimatedPosition = getMoney("as_total_net") - totalLiabilities;

  setSummary("householdIncome", householdIncome);
  setSummary("allLiabilities", totalLiabilities);
  setSummary("estimatedPosition", estimatedPosition);
}

function syncYesNoFields() {
  form.querySelectorAll("[data-yes-no]").forEach((group) => {
    const key = group.dataset.yesNo;
    const selected = form.querySelector(`input[name="${key}"]:checked`);
    const yesField = form.elements[`${key}_yes`];
    const noField = form.elements[`${key}_no`];

    if (yesField) {
      yesField.value = selected?.value === "yes" ? "Yes" : "";
    }

    if (noField) {
      noField.value = selected?.value === "no" ? "No" : "";
    }
  });
}

function getPdfPayload() {
  const payload = {};

  form.querySelectorAll("[name]").forEach((field) => {
    if (field.type === "radio") {
      return;
    }

    if (field.type === "checkbox") {
      payload[field.name] = field.checked ? field.value : "";
      return;
    }

    payload[field.name] = field.value || "";
  });

  return payload;
}

function fillPdfField(pdfForm, name, rawValue) {
  let field;

  try {
    field = pdfForm.getField(name);
  } catch {
    return;
  }

  const value = String(rawValue || "");

  if (typeof field.setText === "function") {
    field.setText(value);
    return;
  }

  if (typeof field.check === "function") {
    if (shouldCheckPdfField(name, value)) {
      field.check();
    } else if (typeof field.uncheck === "function") {
      field.uncheck();
    }
    return;
  }

  if (typeof field.select === "function" && value) {
    try {
      field.select(value);
    } catch {
      field.setText?.(value);
    }
  }
}

function shouldCheckPdfField(name, value) {
  const normalizedValue = String(value || "").toLowerCase();

  return isAffirmative(normalizedValue) || (name.endsWith("_no") && normalizedValue === "no");
}

function isAffirmative(value) {
  return ["yes", "true", "on", "checked", "confirmed"].includes(String(value).toLowerCase());
}

function getMoney(name) {
  const field = form.elements[name];

  if (!field) {
    return 0;
  }

  return parseMoney(field.value);
}

function parseMoney(value) {
  const numeric = String(value || "").replace(/[^0-9.-]/g, "");
  const parsed = Number.parseFloat(numeric);

  return Number.isFinite(parsed) ? parsed : 0;
}

function setMoney(name, value) {
  const output = form.querySelector(`[data-money-output="${name}"]`);
  const hidden = form.querySelector(`[data-money-hidden="${name}"]`);
  const formatted = formatMoney(value);

  if (output) {
    output.textContent = formatted;
    output.classList.toggle("is-negative", value < 0);
  }

  if (hidden) {
    hidden.value = formatted;
  }
}

function setSummary(name, value) {
  const output = form.querySelector(`[data-summary="${name}"]`);

  if (!output) {
    return;
  }

  output.textContent = formatMoney(value);
  output.classList.toggle("is-negative", value < 0);
}

function formatMoney(value) {
  const amount = Number.isFinite(value) ? value : 0;
  const absolute = Math.abs(amount).toLocaleString("en-CA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return `${amount < 0 ? "-" : ""}$${absolute}`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
