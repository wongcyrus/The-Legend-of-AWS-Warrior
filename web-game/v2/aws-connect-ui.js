import {
  formatRemainingTime,
  resolveRoleArnInput,
  safeHttpUrl,
} from "./account-api.js?v=20261217-cognito-26";

const _copyTimers = new WeakMap();
let _lastCopyAnnouncement = "";

/**
 * Copy text from an element into the clipboard and show accessible feedback
 * in the sibling/referenced live status element without disabling the button.
 */
export async function copyElementText(button, sourceEl, statusEl, tr) {
  const text = String(sourceEl?.textContent || "").trim();
  if (!text) return false;
  let ok = false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok && typeof document !== "undefined" && typeof document.execCommand === "function") {
    const prev = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
    document.body.append(field);
    field.select();
    try {
      ok = Boolean(document.execCommand("copy"));
    } catch {
      ok = false;
    } finally {
      field.remove();
      prev?.focus?.({ preventScroll: true });
    }
  }

  if (button) {
    clearTimeout(_copyTimers.get(button));
    button.removeAttribute("data-copied");
    button.removeAttribute("data-failed");
    button.setAttribute(ok ? "data-copied" : "data-failed", "");
  }
  if (statusEl) {
    let msg = ok
      ? (tr ? tr("common.copied", null, "Copied") : "Copied")
      : (tr ? tr("common.copyFailed", null, "Copy failed") : "Copy failed");
    if (msg === _lastCopyAnnouncement) msg += "\u00A0";
    _lastCopyAnnouncement = msg;
    statusEl.textContent = msg;
  }
  if (button) {
    _copyTimers.set(button, setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      if (statusEl) statusEl.textContent = "";
    }, 2000));
  }
  return ok;
}

/**
 * Bind an accessible 2-tab AWS connection panel (AWS Academy 4h Keys vs. Cross-Account Role)
 * plus Connected Account Summary card, live Account ID -> Role ARN preview, and Copy buttons.
 */
export function bindAwsConnectPanel({
  tabAcademy,
  tabRole,
  panelAcademy,
  panelRole,
  academyInput,
  roleInput,
  rolePreview,
  iamKeyInput,
  connectedCard,
  connectedTitle,
  connectedSubtitle,
  changeConnBtn,
  editorWrap,
  quickCreateLink,
  graderAccountEl,
  externalIdEl,
  copyGraderBtn,
  copyExternalBtn,
  copyStatusEl,
  mismatchHintEl,
  tr = (_key, _params, fallback) => fallback || "",
} = {}) {
  let activeTab = "academy";
  let editorForcedOpen = false;
  let userPickedTab = false;
  let currentPackEnv = "aws_academy";
  let lastStatusInfo = null;

  const updateMismatchHint = () => {
    if (!mismatchHintEl) return;
    if (currentPackEnv === "aws_academy" && activeTab === "role") {
      mismatchHintEl.textContent = tr(
        "key.mismatchAcademy",
        null,
        "Note: The selected Lab Pack requires AWS Academy Learner Lab credentials.",
      );
      mismatchHintEl.hidden = false;
    } else if (currentPackEnv === "aws_free_plan" && activeTab === "academy") {
      mismatchHintEl.textContent = tr(
        "key.mismatchFreePlan",
        null,
        "Note: The selected Lab Pack requires an AWS Free Plan / sandbox account (Cross-Account Role recommended).",
      );
      mismatchHintEl.hidden = false;
    } else {
      mismatchHintEl.textContent = "";
      mismatchHintEl.hidden = true;
    }
  };

  const selectTab = (tabId, { focus = false, userInitiated = false } = {}) => {
    const next = tabId === "role" ? "role" : "academy";
    activeTab = next;
    if (userInitiated) userPickedTab = true;
    const isAcademy = next === "academy";
    if (tabAcademy) {
      tabAcademy.setAttribute?.("aria-selected", isAcademy ? "true" : "false");
      tabAcademy.ariaSelected = isAcademy ? "true" : "false";
      tabAcademy.tabIndex = isAcademy ? 0 : -1;
      tabAcademy.toggleAttribute?.("focusgroupstart", isAcademy);
    }
    if (tabRole) {
      tabRole.setAttribute?.("aria-selected", isAcademy ? "false" : "true");
      tabRole.ariaSelected = isAcademy ? "false" : "true";
      tabRole.tabIndex = isAcademy ? -1 : 0;
      tabRole.toggleAttribute?.("focusgroupstart", !isAcademy);
    }
    if (panelAcademy) panelAcademy.hidden = !isAcademy;
    if (panelRole) panelRole.hidden = isAcademy;
    updateMismatchHint();
    if (focus) {
      (isAcademy ? tabAcademy : tabRole)?.focus?.();
    }
  };

  const updateRolePreview = () => {
    if (!rolePreview || !roleInput) return;
    const raw = String(roleInput.value || "").trim();
    if (!raw) {
      rolePreview.textContent = "";
      rolePreview.hidden = true;
      rolePreview.classList?.remove?.("is-error");
      return;
    }
    const resolved = resolveRoleArnInput(raw);
    if (resolved) {
      rolePreview.textContent = tr(
        "key.rolePreview",
        { arn: resolved },
        `Will assume: ${resolved}`,
      );
      rolePreview.hidden = false;
      rolePreview.classList?.remove?.("is-error");
    } else {
      rolePreview.textContent = tr(
        "key.roleInputInvalid",
        null,
        "Enter a 12-digit AWS Account ID (e.g. 1234-5678-9012) or a valid AwsWarriorGraderRole ARN.",
      );
      rolePreview.hidden = false;
      rolePreview.classList?.add?.("is-error");
    }
  };

  const renderConnectionState = (info, { signedIn = true } = {}) => {
    lastStatusInfo = info || null;
    if (quickCreateLink) {
      const safeUrl = safeHttpUrl(info?.quickCreateUrl || "");
      if (safeUrl) {
        quickCreateLink.href = safeUrl;
        quickCreateLink.removeAttribute?.("aria-disabled");
        quickCreateLink.classList?.remove?.("is-disabled");
      } else {
        quickCreateLink.removeAttribute?.("href");
        quickCreateLink.setAttribute?.("aria-disabled", "true");
        quickCreateLink.classList?.add?.("is-disabled");
      }
    }
    if (graderAccountEl) {
      graderAccountEl.textContent = String(info?.graderAccountId || "").trim() || "—";
    }
    if (externalIdEl) {
      externalIdEl.textContent = String(info?.externalId || "").trim() || "—";
    }

    const isValid = Boolean(signedIn && info?.status === "valid");
    if (connectedCard) {
      connectedCard.hidden = !isValid;
    }
    if (isValid) {
      const acct = String(info?.accountId || "").trim();
      const mode = String(info?.authMode || "");
      if (connectedTitle) {
        connectedTitle.textContent = acct
          ? tr("key.connectedAccount", { accountId: acct }, `Connected · Account ${acct}`)
          : tr("key.connectedGeneric", null, "Connected to AWS");
      }
      if (connectedSubtitle) {
        if (mode === "cross_account_role") {
          connectedSubtitle.textContent = tr(
            "key.connectedRoleSub",
            null,
            "Cross-Account Role · Never expires · Delete CloudFormation stack anytime to revoke",
          );
        } else if (mode === "iam_key" || !info?.isTemporary) {
          connectedSubtitle.textContent = tr(
            "key.connectedIamKeySub",
            null,
            "IAM Access Key · Active connection",
          );
        } else {
          const rem = typeof info?.estimatedRemainingSeconds === "number"
            ? formatRemainingTime(info.estimatedRemainingSeconds)
            : "";
          connectedSubtitle.textContent = rem
            ? tr("key.connectedAcademySub", { time: rem }, `AWS Academy Learner Lab · ~${rem} remaining in 4-hour session`)
            : tr("key.connectedAcademyNoTimeSub", null, "AWS Academy Learner Lab · 4-hour session");
        }
      }
    }
    if (editorWrap) {
      editorWrap.hidden = isValid && !editorForcedOpen;
    }
    if (changeConnBtn && isValid) {
      changeConnBtn.textContent = editorForcedOpen
        ? tr("key.hideConnectionEditor", null, "Hide")
        : tr("key.changeConnection", null, "Change Connection");
      changeConnBtn.setAttribute?.("aria-expanded", editorForcedOpen ? "true" : "false");
    }
    updateMismatchHint();
  };

  const setPackEnvironment = env => {
    const clean = String(env || "aws_academy").trim().toLowerCase();
    currentPackEnv = clean || "aws_academy";
    const hasDraft = Boolean(
      String(academyInput?.value || "").trim()
      || String(roleInput?.value || "").trim()
      || String(iamKeyInput?.value || "").trim()
    );
    if (!userPickedTab && !hasDraft) {
      if (currentPackEnv === "aws_free_plan") {
        selectTab("role");
      } else if (currentPackEnv === "aws_academy") {
        selectTab("academy");
      }
    }
    updateMismatchHint();
  };

  const getRawCredentialsToSubmit = () => {
    const academyVal = String(academyInput?.value || "").trim();
    const roleVal = String(roleInput?.value || "").trim();
    const iamVal = String(iamKeyInput?.value || "").trim();

    if (activeTab === "role") {
      if (roleVal) {
        const resolved = resolveRoleArnInput(roleVal);
        if (!resolved) {
          throw new Error(tr(
            "key.roleInputInvalid",
            null,
            "Enter a 12-digit AWS Account ID (e.g. 1234-5678-9012) or a valid AwsWarriorGraderRole ARN.",
          ));
        }
        return { raw: resolved, focusEl: roleInput };
      }
      if (iamVal) {
        return { raw: iamVal, focusEl: iamKeyInput };
      }
      if (academyVal) {
        return { raw: academyVal, focusEl: academyInput };
      }
      return { raw: "", focusEl: roleInput };
    }

    if (academyVal) {
      return { raw: academyVal, focusEl: academyInput };
    }
    if (roleVal) {
      const resolved = resolveRoleArnInput(roleVal);
      if (!resolved) {
        throw new Error(tr(
          "key.roleInputInvalid",
          null,
          "Enter a 12-digit AWS Account ID (e.g. 1234-5678-9012) or a valid AwsWarriorGraderRole ARN.",
        ));
      }
      return { raw: resolved, focusEl: roleInput };
    }
    if (iamVal) {
      return { raw: iamVal, focusEl: iamKeyInput };
    }
    return { raw: "", focusEl: academyInput };
  };

  const clearInputs = () => {
    if (academyInput) academyInput.value = "";
    if (roleInput) roleInput.value = "";
    if (iamKeyInput) iamKeyInput.value = "";
    updateRolePreview();
  };

  const openEditor = (focusInput = true) => {
    editorForcedOpen = true;
    if (editorWrap) editorWrap.hidden = false;
    if (changeConnBtn) {
      changeConnBtn.textContent = tr("key.hideConnectionEditor", null, "Hide");
      changeConnBtn.setAttribute?.("aria-expanded", "true");
    }
    if (focusInput) {
      (activeTab === "role" ? roleInput : academyInput)?.focus?.();
    }
  };

  const resetDialogView = () => {
    editorForcedOpen = false;
    userPickedTab = false;
    if (lastStatusInfo) {
      renderConnectionState(lastStatusInfo, { signedIn: true });
    }
  };

  // Wire tab click & keyboard navigation (ArrowLeft / ArrowRight / Home / End)
  const handleTabKeyDown = event => {
    const key = event.key;
    if (key === "ArrowRight" || key === "ArrowLeft" || key === "Home" || key === "End") {
      event.preventDefault();
      const target = key === "Home"
        ? "academy"
        : key === "End"
          ? "role"
          : (activeTab === "academy" ? "role" : "academy");
      selectTab(target, { focus: true, userInitiated: true });
    }
  };
  tabAcademy?.addEventListener?.("click", () => selectTab("academy", { userInitiated: true }));
  tabRole?.addEventListener?.("click", () => selectTab("role", { userInitiated: true }));
  tabAcademy?.addEventListener?.("keydown", handleTabKeyDown);
  tabRole?.addEventListener?.("keydown", handleTabKeyDown);

  roleInput?.addEventListener?.("input", updateRolePreview);
  roleInput?.addEventListener?.("blur", updateRolePreview);

  changeConnBtn?.addEventListener?.("click", () => {
    editorForcedOpen = !editorForcedOpen;
    if (editorWrap) editorWrap.hidden = !editorForcedOpen;
    changeConnBtn.textContent = editorForcedOpen
      ? tr("key.hideConnectionEditor", null, "Hide")
      : tr("key.changeConnection", null, "Change Connection");
    changeConnBtn.setAttribute?.("aria-expanded", editorForcedOpen ? "true" : "false");
    if (editorForcedOpen) {
      (activeTab === "role" ? roleInput : academyInput)?.focus?.();
    }
  });

  copyGraderBtn?.addEventListener?.("click", () => {
    void copyElementText(copyGraderBtn, graderAccountEl, copyStatusEl, tr);
  });
  copyExternalBtn?.addEventListener?.("click", () => {
    void copyElementText(copyExternalBtn, externalIdEl, copyStatusEl, tr);
  });

  selectTab("academy");

  return {
    getActiveTab: () => activeTab,
    selectTab,
    setPackEnvironment,
    renderConnectionState,
    getRawCredentialsToSubmit,
    clearInputs,
    openEditor,
    resetDialogView,
    updateRolePreview,
    refreshCopy: () => {
      updateRolePreview();
      updateMismatchHint();
      if (lastStatusInfo) renderConnectionState(lastStatusInfo, { signedIn: true });
    },
  };
}
