 function countStoriesInJira() {
    const tokens = retrieveTokens();
    const jiraApi = jira(tokens.jiraApiToken);

    // Get cached epics to build the same query
    const epics = getIssuesFromCache(CACHE_SHEETS.EPICS);
    const epicKeys = epics.map(e => e.key);

    Logger.log(`Found ${epicKeys.length} epic keys in cache`);
    Logger.log(`First few: ${epicKeys.slice(0, 5).join(', ')}`);

    // Count stories in JIRA (same JQL as updateStoriesCache)
    const jql = `parent in (${epicKeys.join(',')})`;
    Logger.log(`JQL: ${jql.substring(0, 200)}...`);

    // This will log the count
    const stories = jiraApi.searchIssuesByJQL(jql, null);
    Logger.log(`JIRA returned ${stories.length} stories`);
    Logger.log(`Cache has ${446402} rows`);
    Logger.log(`Difference: ${446402 - stories.length} (stale rows in cache)`);
  }