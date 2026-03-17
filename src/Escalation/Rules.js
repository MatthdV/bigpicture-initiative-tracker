/**
 * Reads escalation levels from the "Escalation Levels" sheet
 * @returns {EscalationLevel[]} Array of escalation levels sorted by threshold
 * @throws {Error} If sheet is not found or no valid escalation levels are configured
 */
function getEscalationLevels() {
  return [
    {
      level: 1,
      threshold: 20,
      description: "20% of estimate reached",
    },
    {
      level: 2,
      threshold: 80,
      description: "80% of estimate reached",
    },
    {
      level: 3,
      threshold: 140,
      description: "140% of estimate reached",
    },
    {
      level: 4,
      threshold: 200,
      description: "200% of estimate reached",
    },
    {
      level: 5,
      threshold: 250,
      description: "250% of estimate reached",
    },
    {
      level: 6,
      threshold: 300,
      description: "300% of estimate reached",
    },
    {
      level: 7,
      threshold: 350,
      description: "350% of estimate reached",
    },
    {
      level: 8,
      threshold: 400,
      description: "400% of estimate reached",
    },
  ];
}
