/**
 * @typedef {Object} EscalationLevel
 * @property {number} level - Numeric level (1-4)
 * @property {number} threshold - Percentage threshold
 * @property {string} description - Human-readable description
 */

/**
 * @typedef {Object} EscalatedInitiative
 * @property {ReportRawRowData} data - The original initiative data
 * @property {number} percentageSpent - Percentage of time spent vs estimate
 * @property {EscalationLevel} escalationLevel - Determined escalation level
 * @property {number} hoursSpent - Total hours spent (MDs * 8)
 * @property {number} originalEstimate - Original estimate in hours
 * @property {string} asanaGid - GID of the Asana task
 */
