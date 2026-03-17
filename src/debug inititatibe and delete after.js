/**
 * DebugAndDeleteAfter.js - Read-only diagnostic for escalation creation failures
 *
 * Checks why initiatives (e.g. QR-1538, QR-1577) show huge spending in Main Report
 * but no escalation was created. NO ACTIONS TAKEN - read-only.
 *
 * Dependencies: Report Raw sheet, Escalation_Tracking sheet, Asana API (optional)
 * n8n: NOT REQUIRED
 *
 * Run: debugEscalationCauses() or debugEscalationCausesForKeys(['QR-1538','QR-1577'])
 * Delete this file after use.
 */

/* eslint-disable no-undef */

function __DebugEscalationCauses() {
  const ALLOWED_QUARTERS = ["permanent", "24q4", "25q1", "25q2", "25q3", "25q4"];
  const ALLOWED_STATUSES = ["to do", "in progress"];

  /**
   * Finds raw rows matching the given key (by featureKey or initiativeKey)
   */
  function _findRawRowsForKey(rawData, key) {
    const normalized = String(key || "").trim().toUpperCase();
    if (!normalized) return [];
    return rawData.filter(
      (r) =>
        (r.featureKey && String(r.featureKey).toUpperCase() === normalized) ||
        (r.initiativeKey && String(r.initiativeKey).toUpperCase() === normalized)
    );
  }

  /**
   * Computes burn rate and escalation level for a row (same logic as Initiatives.findEscalatedInitiatives)
   */
  function _computeEscalationInfo(row) {
    const hoursSpent = (row.totalMDs || 0) * 8;
    const originalEstimate = row.manualOriginalEstimate;
    const approvedReEstimate = row.approvedReEstimate;
    const estimate =
      approvedReEstimate && approvedReEstimate > 0
        ? approvedReEstimate
        : originalEstimate;

    if (!estimate || estimate <= 0 || originalEstimate === -1) {
      return { percentageSpent: null, escalationLevel: null, estimate: estimate || originalEstimate, hoursSpent };
    }

    const percentageSpent = (hoursSpent / estimate) * 100;
    const escalationLevels = getEscalationLevels();
    let escalationLevel = null;
    for (let i = escalationLevels.length - 1; i >= 0; i--) {
      if (percentageSpent >= escalationLevels[i].threshold) {
        escalationLevel = escalationLevels[i];
        break;
      }
    }

    return {
      percentageSpent,
      escalationLevel,
      estimate,
      hoursSpent,
    };
  }

  /**
   * Runs all read-only checks for a single row and returns a diagnostic object
   */
  function _diagnoseRow(row, jiraKey, escalationInfo, cacheOrNull, deduplicatedRow) {
    const status = String(row.status || "").toLowerCase().trim();
    const pm = row.productManager || "";
    const em = row.engineeringManager || "";
    const haystack = `${row.feature || ""} ${row.labels || ""}`.toLowerCase();

    const results = {
      jiraKey,
      compositeKey: `${row.initiativeKey}|${row.featureKey}`,
      feature: (row.feature || "").substring(0, 50),
      status,
      productManager: pm,
      engineeringManager: em,
      manualOriginalEstimate: row.manualOriginalEstimate,
      approvedReEstimate: row.approvedReEstimate,
      totalMDs: row.totalMDs,
      percentageSpent: escalationInfo.percentageSpent,
      escalationLevel: escalationInfo.escalationLevel ? escalationInfo.escalationLevel.level : null,
      checks: {},
      summary: [],
    };

    // 1. Status filter
    const statusPass = ALLOWED_STATUSES.includes(status);
    results.checks.statusFilter = {
      pass: statusPass,
      value: row.status,
      expected: "To Do or In Progress",
    };
    if (!statusPass) results.summary.push("FAIL: Status not To Do/In Progress");

    // 2. Quarter filter
    const quarterPass = ALLOWED_QUARTERS.some((q) => haystack.includes(q));
    results.checks.quarterFilter = {
      pass: quarterPass,
      haystack: haystack.substring(0, 80),
      allowed: ALLOWED_QUARTERS.join(", "),
    };
    if (!quarterPass) results.summary.push("FAIL: Feature/Labels missing quarter tag");

    // 3. PM/EM filter
    const pmEmPass = pm !== "N/A" || em !== "N/A";
    results.checks.pmEmFilter = {
      pass: pmEmPass,
      productManager: pm,
      engineeringManager: em,
    };
    if (!pmEmPass) results.summary.push("FAIL: Both PM and EM are N/A");

    // 4. Estimate / burn rate (would it reach any escalation level?)
    const hasEstimate = escalationInfo.estimate && escalationInfo.estimate > 0 && escalationInfo.estimate !== -1;
    const hasLevel = escalationInfo.escalationLevel != null;
    results.checks.estimateAndLevel = {
      pass: hasEstimate && hasLevel,
      hasEstimate,
      estimate: escalationInfo.estimate,
      percentageSpent: escalationInfo.percentageSpent,
      escalationLevel: escalationInfo.escalationLevel ? escalationInfo.escalationLevel.level : null,
    };
    if (!hasEstimate) results.summary.push("FAIL: No valid estimate");
    else if (!hasLevel) results.summary.push("FAIL: Burn rate below 20% threshold");

    // 5. Estimate mismatch (raw vs deduplicated)
    if (deduplicatedRow) {
      const sameComposite =
        deduplicatedRow.initiativeKey === row.initiativeKey &&
        deduplicatedRow.featureKey === row.featureKey;
      const sameEstimate =
        (deduplicatedRow.manualOriginalEstimate || 0) === (row.manualOriginalEstimate || 0) &&
        (deduplicatedRow.approvedReEstimate || 0) === (row.approvedReEstimate || 0);
      results.checks.estimateMismatch = {
        pass: sameComposite && sameEstimate,
        mainReportUsesDeduplicated: true,
        thisRowInDedup: sameComposite,
        estimateSame: sameEstimate,
        dedupRow: sameComposite
          ? {
              manualOriginalEstimate: deduplicatedRow.manualOriginalEstimate,
              approvedReEstimate: deduplicatedRow.approvedReEstimate,
              totalMDs: deduplicatedRow.totalMDs,
            }
          : null,
      };
      if (!sameComposite) results.summary.push("NOTE: Main Report may show different row (dedup)");
      else if (!sameEstimate) results.summary.push("NOTE: Dedup row has different estimates");
    } else {
      results.checks.estimateMismatch = {
        pass: true,
        mainReportUsesDedup: true,
        note: "No duplicate rows - raw = dedup",
      };
    }

    // 6. Level 1 + re-estimate (skip until 80%)
    const level1WithReest =
      escalationInfo.escalationLevel &&
      escalationInfo.escalationLevel.level === 1 &&
      (row.approvedReEstimate || 0) > 0;
    results.checks.level1Reestimate = {
      pass: !level1WithReest,
      skipLevel1: level1WithReest,
      message: level1WithReest
        ? "Level 1 skipped: has approved re-estimate, waiting for 80%"
        : "N/A",
    };
    if (level1WithReest) results.summary.push("FAIL: Level 1 + re-estimate (wait for 80%)");

    // 7. Already approved (needs Asana cache)
    let maxApproved = 0;
    if (cacheOrNull) {
      maxApproved = EscalationCache.getMaxApprovedLevel(jiraKey) || 0;
    }
    const currentLevel = escalationInfo.escalationLevel ? escalationInfo.escalationLevel.level : 0;
    const alreadyApproved = currentLevel > 0 && currentLevel <= maxApproved;
    results.checks.alreadyApproved = {
      pass: !alreadyApproved,
      maxApprovedLevel: maxApproved,
      currentLevel,
      asanaAvailable: !!cacheOrNull,
    };
    if (alreadyApproved) results.summary.push("FAIL: Level already approved");

    // 8. Duplicate prevention (open task at same level)
    let openTaskAtLevel = null;
    if (cacheOrNull && escalationInfo.escalationLevel) {
      openTaskAtLevel = EscalationCache.findOpenEscalationAtLevel(
        jiraKey,
        escalationInfo.escalationLevel.level
      );
    }
    const duplicateExists = !!openTaskAtLevel;
    results.checks.duplicatePrevention = {
      pass: !duplicateExists,
      openTaskExists: duplicateExists,
      taskGid: openTaskAtLevel ? openTaskAtLevel.gid : null,
      asanaAvailable: !!cacheOrNull,
    };
    if (duplicateExists) results.summary.push("FAIL: Open escalation already exists at this level");

    results.allPassed =
      results.checks.statusFilter.pass &&
      results.checks.quarterFilter.pass &&
      results.checks.pmEmFilter.pass &&
      results.checks.estimateAndLevel.pass &&
      results.checks.level1Reestimate.pass &&
      results.checks.alreadyApproved.pass &&
      results.checks.duplicatePrevention.pass;

    return results;
  }

  /**
   * Main entry: diagnose why escalations were not created for given keys
   * @param {string[]} keys - Initiative/Feature keys to check (e.g. ['QR-1538','QR-1577'])
   * @param {boolean} skipAsana - If true, skip Asana cache (for when token unavailable)
   */
  function runDiagnostic(keys, skipAsana) {
    const rawData = ReportRaw.getRawReportData();
    const deduplicated = deduplicateReportData(rawData);

    let cache = null;
    if (!skipAsana) {
      try {
        cache = EscalationCache.build();
      } catch (e) {
        Logger.log("[DebugEscalationCauses] Asana skipped: " + e.message);
      }
    } else {
      Logger.log("[DebugEscalationCauses] Asana check skipped (skipAsana=true)");
    }

    const allResults = [];

    for (const key of keys) {
      const rows = _findRawRowsForKey(rawData, key);
      if (rows.length === 0) {
        allResults.push({
          key: key,
          found: false,
          message: "No rows in Report Raw with featureKey or initiativeKey = " + key,
        });
        continue;
      }

      const keyResults = [];

      for (const row of rows) {
        const jiraKey = row.featureKey || row.initiativeKey || key;
        const escalationInfo = _computeEscalationInfo(row);
        const dedupRow = deduplicated.find(
          (d) =>
            d.initiativeKey === row.initiativeKey && d.featureKey === row.featureKey
        );
        const diag = _diagnoseRow(row, jiraKey, escalationInfo, cache, dedupRow);
        keyResults.push(diag);
      }

      allResults.push({
        key: key,
        found: true,
        rowCount: rows.length,
        results: keyResults,
        anyPassed: keyResults.some(function (r) { return r.allPassed; }),
      });
    }

    return { keys: keys, allResults: allResults, asanaUsed: !!cache };
  }

  /**
   * Formats diagnostic result for Logger output
   */
  function formatForLogger(output) {
    const lines = [];
    lines.push("");
    lines.push("═══════════════════════════════════════════════════════════");
    lines.push("   ESCALATION DEBUG - READ ONLY (no actions taken)");
    lines.push("═══════════════════════════════════════════════════════════");
    lines.push("Asana: " + (output.asanaUsed ? "used" : "skipped"));
    lines.push("");

    for (let i = 0; i < output.allResults.length; i++) {
      const item = output.allResults[i];
      lines.push("───────────────────────────────────────────────────────────");
      lines.push("KEY: " + item.key);
      if (!item.found) {
        lines.push("  " + item.message);
        continue;
      }

      lines.push("  Rows in Report Raw: " + item.rowCount);
      lines.push("  Any would pass all filters: " + (item.anyPassed ? "YES" : "NO"));
      lines.push("");

      for (let j = 0; j < item.results.length; j++) {
        const r = item.results[j];
        lines.push("  --- Row " + (j + 1) + ": " + r.compositeKey + " ---");
        lines.push("    Feature: " + r.feature + "...");
        lines.push("    Status: " + r.status + " | PM: " + r.productManager + " | EM: " + r.engineeringManager);
        lines.push(
          "    Estimate: orig=" + r.manualOriginalEstimate + " reEst=" + r.approvedReEstimate + " | MDs: " + r.totalMDs
        );
        lines.push(
          "    Burn: " + (r.percentageSpent != null ? Math.round(r.percentageSpent) + "%" : "N/A") + " → Level " + (r.escalationLevel != null ? r.escalationLevel : "N/A")
        );
        lines.push("    Checks:");
        lines.push("      Status:     " + (r.checks.statusFilter.pass ? "✓" : "✗") + " " + r.checks.statusFilter.value + " (need: " + r.checks.statusFilter.expected + ")");
        lines.push("      Quarter:   " + (r.checks.quarterFilter.pass ? "✓" : "✗"));
        lines.push("      PM/EM:     " + (r.checks.pmEmFilter.pass ? "✓" : "✗"));
        lines.push("      Estimate:  " + (r.checks.estimateAndLevel.pass ? "✓" : "✗"));
        lines.push("      L1+Reest:  " + (r.checks.level1Reestimate.pass ? "✓" : "✗") + " " + r.checks.level1Reestimate.message);
        lines.push("      Approved:  " + (r.checks.alreadyApproved.pass ? "✓" : "✗") + " (max approved: " + r.checks.alreadyApproved.maxApprovedLevel + ")");
        lines.push("      Duplicate: " + (r.checks.duplicatePrevention.pass ? "✓" : "✗") + " (open task: " + r.checks.duplicatePrevention.openTaskExists + ")");
        if (r.summary.length) {
          lines.push("    Summary: " + r.summary.join("; "));
        }
        lines.push("    ALL PASSED: " + (r.allPassed ? "YES" : "NO"));
        lines.push("");
      }
    }

    lines.push("═══════════════════════════════════════════════════════════");
    lines.push("   END DEBUG");
    lines.push("═══════════════════════════════════════════════════════════");
    return lines.join("\n");
  }

  return {
    runDiagnostic: runDiagnostic,
    formatForLogger: formatForLogger,
  };
}

const DebugEscalationCauses = __DebugEscalationCauses();

/**
 * Run diagnostic for QR-1538 and QR-1577 (or prompt for keys).
 * READ-ONLY - no escalations created, no n8n calls.
 * Asana: used if token is configured; otherwise skipped.
 */
function debugEscalationCauses() {
  const defaultKeys = ["QR-1538", "QR-1577"];
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt(
    "Debug escalation causes",
    "Enter initiative/feature keys (comma-separated). Default: " + defaultKeys.join(", "),
    ui.ButtonSet.OK_CANCEL
  );

  let keys = defaultKeys;
  if (result.getSelectedButton() === ui.Button.OK && result.getResponseText()) {
    keys = result
      .getResponseText()
      .split(",")
      .map(function (k) { return k.trim(); })
      .filter(function (k) { return k.length > 0; });
  }
  if (keys.length === 0) keys = defaultKeys;

  const output = DebugEscalationCauses.runDiagnostic(keys, false);
  const text = DebugEscalationCauses.formatForLogger(output);
  Logger.log(text);
  SpreadsheetApp.getUi().alert(
    "Debug complete. Check View → Logs (Ctrl+Enter) for full output."
  );
}

/**
 * Run diagnostic for specific keys without UI prompt.
 * @param {string[]} keys - e.g. ['QR-1538','QR-1577']
 * @param {boolean} skipAsana - true to skip Asana (e.g. in sandbox without token)
 */
function debugEscalationCausesForKeys(keys, skipAsana) {
  const k = Array.isArray(keys) ? keys : [String(keys)];
  const output = DebugEscalationCauses.runDiagnostic(k, skipAsana || false);
  Logger.log(DebugEscalationCauses.formatForLogger(output));
  return output;
}
