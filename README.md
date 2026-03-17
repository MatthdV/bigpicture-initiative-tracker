# BigPicture - Initiative Tracker & Escalation Engine

A Google Apps Script application for tracking engineering initiatives across Jira and Asana, with automated escalation workflows and executive reporting.

## Features

- **Cross-Platform Sync**: Bi-directional sync between Jira initiatives and Asana projects
- **Automated Escalation**: Multi-level escalation engine (L1-L5) based on configurable rules
- **Executive Reports**: Auto-generated weekly/monthly reports with initiative health status
- **Re-estimation Tracking**: Tracks original vs. actual estimates with variance analysis
- **Modular Architecture**: Separated API, Sheet, Escalation, and Utils layers

## Architecture

```
src/
├── API/Asana.js              # Asana REST API wrapper
├── Escalation/
│   ├── EscalationLogic.js    # Core escalation rules engine
│   ├── Initiatives.js        # Initiative health monitoring
│   ├── Rules.js              # Configurable rule definitions
│   └── EscalationCache.js    # Performance caching layer
├── Sheet/
│   ├── SpreadSheet.js        # Google Sheets interactions
│   ├── Settings.js           # Configuration management
│   └── ReportRaw.js          # Raw data for reporting
├── Utils/
│   ├── Authentication.js     # API token management
│   ├── Types.js              # Type definitions
│   └── Utilities.js          # Shared helpers
├── Code.js                   # Main entry point
├── Report.js                 # Report generation
└── AccountInfo.js            # Account & connection management
```

## Author

**Matthieu de Villele** - Senior Automation Engineer
