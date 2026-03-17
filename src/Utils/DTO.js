function _getFieldByGid(custom_fields, gid) {
  const cf = custom_fields.find((c) => c.gid === gid);
  if (!cf) {
    return null;
  }
  if ("enum_value" in cf) {
    return cf.enum_value;
  }
  if ("people_value" in cf) {
    return cf.people_value;
  }
  if ("number_value" in cf) {
    return cf.number_value;
  }
  return cf.text_value;
}

/**
 * Extracts JIRA key from URL or returns key if already extracted
 * Handles trailing slashes, query params, and edge cases
 * @param {string} input - Either a JIRA key (e.g., "QR-1279") or URL
 * @returns {string|null} The extracted JIRA key or null if invalid
 */
function _extractJiraKey(input) {
  if (!input || typeof input !== 'string') return null;
  
  const trimmed = input.trim();
  
  // If it's already a JIRA key (e.g., "QR-1279"), return it
  const keyPattern = /^[A-Z]+-\d+$/;
  if (keyPattern.test(trimmed)) {
    return trimmed;
  }
  
  // Otherwise, extract from URL
  try {
    const cleanUrl = trimmed.split('?')[0].split('#')[0];
    const withoutTrailingSlash = cleanUrl.replace(/\/+$/, '');
    const segments = withoutTrailingSlash.split('/');
    const lastSegment = segments[segments.length - 1];
    
    if (keyPattern.test(lastSegment)) {
      return lastSegment;
    }
  } catch (e) {
    // Fall through
  }
  
  return null;
}

function TaskDTO(data) {
  const ASANA_CUSTOM_FIELDS_MAP = {
    DECISION: "1209055624644920", // enum   -> Initiative Escalation Decision
    NEW_EST: "1209055390087111", // number -> New Estimation (Total h)
    JIRA_KEY: "1207650952964344", // text   -> JIRA ticket (Read only)
    JIRA_LINK: "1207102103321209", // text   -> Jira link (read-only)
    ESC_LVL: "1209055625154805", // number -> Escalation Level.n
    ORG_EST_ENG: "1207921702169258", // number -> OrgEst Eng
    ORG_EST_OTH: "1208169980261768", // number -> OrgEst Others
    EM: "1208150820765640", // people -> EM (Responsible)
    PM: "1208150820765644", // people -> PM (Responsible)
    SPENT_H: "1207921704130775", // number -> Spend Hrs (Read only)
    QUARTER: "1207921702169271", // enum   -> Initiative Quarter
    STAKEHOLDER: "1209601471207719", // people -> Stakeholder
    ORG_TASK: "1209601556904423", // text   -> Asana GID of ori initiative
  };

  const customFields = data.custom_fields;
  const fields = {};

  for (const [key, gid] of Object.entries(ASANA_CUSTOM_FIELDS_MAP)) {
    fields[key] = _getFieldByGid(customFields, gid);
  }

  // Robust JIRA key extraction with fallback
  fields.JIRA_KEY = _extractJiraKey(fields.JIRA_KEY) 
    || _extractJiraKey(fields.JIRA_LINK) 
    || null;

  const escalationLevels = getEscalationLevels();
  // Find highest applicable escalation level
  let escalationLevel = null;
  for (let i = escalationLevels.length - 1; i >= 0; i--) {
    if (fields.ESC_LVL >= escalationLevels[i].threshold) {
      escalationLevel = escalationLevels[i];
      break;
    }
  }

  return {
    ...fields,
    ...data,
    escalationLevel,
  };
}
