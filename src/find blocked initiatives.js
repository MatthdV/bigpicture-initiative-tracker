/**
 * FindBlockedEscalations.js - Find initiatives that should have escalations but are blocked
 *
 * Scans ALL Report Raw initiatives, identifies those that cross escalation thresholds
 * but are blocked by filters (quarter, status, PM/EM, approved, duplicate, etc.),
 * and writes a report to "Blocked Escalations Report" sheet.
 *
 * Read-only. No escalation creation. No n8n.
 * Run: findAllBlockedEscalations()
 */

/* eslint-disable no-undef */

// Keep in sync with Escalation/Initiatives.js allowedQuarters
const ALLOWED_QUARTERS = ["permanent", "24q4", "25q1", "25q2", "25q3", "25q4", "26q1", "26q2", "26q3", "26q4"];
const ALLOWED_STATUSES = ["to do", "in progress"];
const SHEET_NAME = "Blocked Escalations Report";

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

function _runChecksAndCollectBlockers(row, jiraKey, escalationInfo, cacheOrNull, deduplicatedRow) {
  const status = String(row.status || "").toLowerCase().trim();
  const pm = row.productManager || "";
  const em = row.engineeringManager || "";
  const haystack = ((row.feature || "") + " " + (row.labels || "")).toLowerCase();

  const blockers = [];

  if (!ALLOWED_STATUSES.includes(status)) {
    blockers.push("Status");
  }
  if (!ALLOWED_QUARTERS.some(function (q) { return haystack.indexOf(q) >= 0; })) {
    blockers.push("Quarter");
  }
  if (pm === "N/A" && em === "N/A") {
    blockers.push("PM/EM");
  }

  const hasEstimate = escalationInfo.estimate && escalationInfo.estimate > 0 && escalationInfo.estimate !== -1;
  const hasLevel = escalationInfo.escalationLevel != null;
  if (!hasEstimate || !hasLevel) {
    blockers.push("Estimate");
  }

  if (deduplicatedRow) {
    const sameComposite =
      deduplicatedRow.initiativeKey === row.initiativeKey &&
      deduplicatedRow.featureKey === row.featureKey;
    const sameEstimate =
      (deduplicatedRow.manualOriginalEstimate || 0) === (row.manualOriginalEstimate || 0) &&
      (deduplicatedRow.approvedReEstimate || 0) === (row.approvedReEstimate || 0);
    if (!sameComposite || !sameEstimate) {
      blockers.push("Estimate mismatch");
    }
  }

  const level1WithReest =
    escalationInfo.escalationLevel &&
    escalationInfo.escalationLevel.level === 1 &&
    (row.approvedReEstimate || 0) > 0;
  if (level1WithReest) {
    blockers.push("L1+Reest");
  }

  if (cacheOrNull) {
    const maxApproved = EscalationCache.getMaxApprovedLevel(jiraKey) || 0;
    const currentLevel = escalationInfo.escalationLevel ? escalationInfo.escalationLevel.level : 0;
    if (currentLevel > 0 && currentLevel <= maxApproved) {
      blockers.push("Approved");
    }
    if (escalationInfo.escalationLevel) {
      const openTask = EscalationCache.findOpenEscalationAtLevel(jiraKey, escalationInfo.escalationLevel.level);
      if (openTask) {
        blockers.push("Duplicate");
      }
    }
  } else {
    blockers.push("Asana unavailable");
  }

  return blockers;
}

function findAllBlockedEscalations() {
  const rawData = ReportRaw.getRawReportData();
  const deduplicated = deduplicateReportData(rawData);

  let cache = null;
  try {
    cache = EscalationCache.build();
  } catch (e) {
    Logger.log("[FindBlockedEscalations] Asana skipped: " + e.message);
  }

  const blocked = [];

  for (let i = 0; i < rawData.length; i++) {
    const row = rawData[i];
    const escalationInfo = _computeEscalationInfo(row);

    if (!escalationInfo.escalationLevel) continue;

    const jiraKey = row.featureKey || row.initiativeKey;
    if (!jiraKey) continue;

    const dedupRow = deduplicated.find(function (d) {
      return d.initiativeKey === row.initiativeKey && d.featureKey === row.featureKey;
    });

    const blockers = _runChecksAndCollectBlockers(row, jiraKey, escalationInfo, cache, dedupRow);
    if (blockers.length === 0) continue;

    const status = String(row.status || "").toLowerCase().trim();
    if (status !== "to do" && status !== "in progress") continue;

    blocked.push({
      featureKey: jiraKey,
      initiativeKey: row.initiativeKey || "",
      feature: (row.feature || "").substring(0, 60),
      status: row.status || "",
      burnPct: Math.round(escalationInfo.percentageSpent || 0),
      level: escalationInfo.escalationLevel ? escalationInfo.escalationLevel.level : 0,
      productManager: row.productManager || "",
      engineeringManager: row.engineeringManager || "",
      blockedBy: blockers.join("; "),
    });
  }

  blocked.sort(function (a, b) {
    return (b.burnPct || 0) - (a.burnPct || 0);
  });

  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
  }

  sheet.clear();

  const headers = ["Feature Key", "Initiative Key", "Feature", "Status", "Burn %", "Level", "PM", "EM", "Blocked By"];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
  sheet.setFrozenRows(1);

  if (blocked.length > 0) {
    const rows = blocked.map(function (b) {
      return [
        b.featureKey,
        b.initiativeKey,
        b.feature,
        b.status,
        b.burnPct,
        b.level,
        b.productManager,
        b.engineeringManager,
        b.blockedBy,
      ];
    });
    sheet.getRange(2, 1, blocked.length, headers.length).setValues(rows);
  }

  Logger.log("[FindBlockedEscalations] Found " + blocked.length + " blocked initiatives. Report written to '" + SHEET_NAME + "'.");
}
