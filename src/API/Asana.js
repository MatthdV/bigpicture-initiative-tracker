/**
 * Asana API class
 * @param {string} apiToken - The Asana API access token
 */
function AsanaAPI(apiToken) {
  const HTTP_STATUS_CODES = Object.freeze({
    OK: 200,
    CREATED: 201,
    NOT_FOUND: 404,
    REQUEST_TIMEOUT: 408,
    UNPROCESSABLE_ENTITY: 422,
    INTERNAL_SERVER_ERROR: 500,
  });

  // Add base API URL
  const baseUrl = "https://app.asana.com/api/1.0/";

  /**
   * Get the fetch options for the Asana API
   * @param {string} method - The HTTP method to use
   * @param {Object} headers - The headers to use
   * @param {Object} payload - The payload to use
   * @returns {Object} The fetch options
   */
  const getFetchOptions = function (method, headers, payload) {
    let options = {
      method: method,
      contentType: "application/json",
    };

    if (headers !== undefined) {
      options["headers"] = headers;
    }

    if (payload !== undefined) {
      options["payload"] = payload;
    }

    return options;
  };

  if (!apiToken || apiToken === "")
    throw Error("Missing Asana API access token or url");
  const headers = {
    Authorization: `Bearer ${apiToken}`,
    "Content-Type": "application/json; charset=UTF-8",
  };

  /**
   * Get all tasks in a specific section
   * @param {string} sectionGid - Section global ID
   * @returns {Array} Array of task objects
   */
  function getSectionTasks(sectionGid) {
    let tasks = [];
    let nextPage = null;

    do {
      const endpoint = `sections/${sectionGid}/tasks?limit=100${nextPage ? `&offset=${nextPage}` : ""}`;
      const response = _fetchPaginated(endpoint);
      tasks = tasks.concat(response.data);
      nextPage = response.next_page?.offset;
    } while (nextPage);

    return tasks;
  }

  /**
   * Get all subtasks for a parent task
   * @param {string} parentGid - Parent task global ID
   * @returns {Array} Array of subtask objects
   */
  function getSubtasks(parentGid) {
    let subtasks = [];
    let nextPage = null;

    do {
      const endpoint = `tasks/${parentGid}/subtasks?limit=100&opt_fields=gid,name,resource_type,created_at,completed,completed_at,custom_fields${nextPage ? `&offset=${nextPage}` : ""}`;
      const response = _fetchPaginated(endpoint);
      subtasks = subtasks.concat(response.data);
      nextPage = response.next_page?.offset;
    } while (nextPage);

    return subtasks;
  }

  /**
   * Private method to handle paginated API requests
   * @param {string} endpoint - API endpoint
   * @returns {Object} Response data
   */
  const _fetchPaginated = function (endpoint) {
    const url = baseUrl + endpoint;
    const options = getFetchOptions("get", headers);

    const response = UrlFetchApp.fetch(url, options);
    const statusCode = response.getResponseCode();

    if (statusCode !== HTTP_STATUS_CODES.OK) {
      throw new Error(
        `Asana API Error: ${statusCode} - ${response.getContentText()}`
      );
    }

    return JSON.parse(response.getContentText());
  };

  /**
   * Update an existing task
   * @param {string} taskGid - Task global ID
   * @param {Object} data - Fields to update (e.g. { completed: true })
   * @returns {Object} The updated task
   */
  function updateTask(taskGid, data) {
    const url = baseUrl + `tasks/${taskGid}`;
    const options = getFetchOptions("put", headers, JSON.stringify({ data: data }));
    
    const response = UrlFetchApp.fetch(url, options);
    const statusCode = response.getResponseCode();
    
    if (statusCode !== HTTP_STATUS_CODES.OK) {
      throw new Error(
        `Asana API Error (Update): ${statusCode} - ${response.getContentText()}`
      );
    }
    return JSON.parse(response.getContentText()).data;
  }

  /**
   * Get a single task by GID
   * @param {string} taskGid - Task global ID
   * @returns {Object} The task object
   */
  function getTask(taskGid) {
    const url = baseUrl + `tasks/${taskGid}?opt_fields=gid,name,resource_type,created_at,completed,completed_at,custom_fields`;
    const options = getFetchOptions("get", headers);

    const response = UrlFetchApp.fetch(url, options);
    const statusCode = response.getResponseCode();

    if (statusCode !== HTTP_STATUS_CODES.OK) {
      throw new Error(
        `Asana API Error (Get Task): ${statusCode} - ${response.getContentText()}`
      );
    }
    return JSON.parse(response.getContentText()).data;
  }

  /**
   * Get a single task by GID including description (notes field)
   * @param {string} taskGid - Task global ID
   * @returns {Object} The task object with notes field
   */
  function getTaskWithDescription(taskGid) {
    const url = baseUrl + `tasks/${taskGid}?opt_fields=gid,name,notes,resource_type,created_at,completed,completed_at,custom_fields`;
    const options = getFetchOptions("get", headers);

    const response = UrlFetchApp.fetch(url, options);
    const statusCode = response.getResponseCode();

    if (statusCode !== HTTP_STATUS_CODES.OK) {
      throw new Error(
        `Asana API Error (Get Task with Description): ${statusCode} - ${response.getContentText()}`
      );
    }
    return JSON.parse(response.getContentText()).data;
  }

  /**
   * Adds a comment to a task
   * @param {string} taskGid - Task global ID
   * @param {string} text - Comment text
   * @returns {Object} The created story object
   */
  function addTaskComment(taskGid, text) {
    const url = baseUrl + `tasks/${taskGid}/stories`;
    const payload = JSON.stringify({ data: { text: text } });
    const options = getFetchOptions("post", headers, payload);
    
    const response = UrlFetchApp.fetch(url, options);
    const statusCode = response.getResponseCode();
    
    if (statusCode !== HTTP_STATUS_CODES.CREATED && statusCode !== HTTP_STATUS_CODES.OK) {
      throw new Error(
        `Asana API Error (Add Comment): ${statusCode} - ${response.getContentText()}`
      );
    }
    return JSON.parse(response.getContentText()).data;
  }

  return {
    getSectionTasks,
    getSubtasks,
    getTask,
    getTaskWithDescription,
    updateTask,
    addTaskComment,
  };
}
