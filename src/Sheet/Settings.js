const settingsSheetName = "Settings";

function getSettingsFromSheet() {
  const settingsSheet = spreadSheet.getSheetByName(settingsSheetName);
  const values = settingsSheet.getDataRange().getValues();
  const settings = values.slice(1).map((v) => ({
    key: v[0].trim(),
    value: v[1].trim(),
  }));

  const averageMD = Number(settings.find((s) => s.key === "AverageMD").value);
  Logger.log(`Extracted Average MD '${averageMD}'`);

  return {
    averageMD: averageMD,
  };
}
