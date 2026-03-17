function resetTokens() {
  PropertiesService.getUserProperties().deleteProperty("ASANA_API_TOKEN");
}

function retrieveTokens() {
  let asanaApiToken =
    PropertiesService.getUserProperties().getProperty("ASANA_API_TOKEN");
  if (!asanaApiToken) {
    asanaApiToken = showGetTokenPrompt("Asana");
    if (asanaApiToken && asanaApiToken.length > 0) {
      PropertiesService.getUserProperties().setProperty(
        "ASANA_API_TOKEN",
        asanaApiToken
      );
    }
  }

  return {
    asanaApiToken,
  };
}

function showGetTokenPrompt(apiName) {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt(
    `Let\'s set up ${apiName} API token!`,
    "Please enter your authentication token:",
    ui.ButtonSet.OK_CANCEL
  );

  // Process the user's response.
  const button = result.getSelectedButton();
  const text = result.getResponseText();
  if (button == ui.Button.OK) {
    return text;
  } else if (button == ui.Button.CANCEL) {
    // User clicked "Cancel".
  } else if (button == ui.Button.CLOSE) {
    // User clicked X in the title bar.
  }
}
