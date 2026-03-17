function getTomorrowDate() {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  return tomorrow;
}

function secondsToHours(seconds) {
  if (isNaN(seconds)) {
    return "";
  }

  const hours = seconds / 3600;
  return Math.round(hours * 100) / 100;
}

function secondsToMandays(seconds) {
  const secondsInAnHour = 3600;
  const hoursInADay = 8;
  const secondsInAManday = secondsInAnHour * hoursInADay;

  return (seconds / secondsInAManday).toFixed();
}

function hoursToMandays(hours, hoursPerDay = 8) {
  if (hours === "") {
    return "";
  }

  if (typeof hours !== "number" || hours < 0) {
    throw new Error("Invalid input: hours must be a non-negative number.");
  }

  if (typeof hoursPerDay !== "number" || hoursPerDay <= 0) {
    throw new Error("Invalid input: hoursPerDay must be a positive number.");
  }

  return (hours / hoursPerDay).toFixed();
}

function getUtcDateString(date) {
  if (date === "") return "";

  const year = date.getFullYear().toString();
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const day = date.getDate().toString().padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function subtractDays(date, days) {
  let result = new Date(date);
  result.setDate(result.getDate() - days);
  return result;
}

function chunkArray(array, chunkSize) {
  if (!Array.isArray(array)) {
    throw new Error("Input should be an array");
  }
  if (typeof chunkSize !== "number" || chunkSize <= 0) {
    throw new Error("Chunk size should be a positive number");
  }

  let chunks = [];
  for (let i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }

  return chunks;
}

function sortByStringField(array, field) {
  return array.sort((a, b) => {
    const nameA = a[field].toString().toUpperCase();
    const nameB = b[field].toString().toUpperCase();
    if (nameA < nameB) {
      return -1;
    }
    if (nameA > nameB) {
      return 1;
    }
    return 0;
  });
}

function sortArrayByOrder(array, orderArray) {
  array.sort((a, b) => {
    let indexA = orderArray.indexOf(a.strategicObjective);
    let indexB = orderArray.indexOf(b.strategicObjective);

    if (indexA === -1) indexA = Infinity;
    if (indexB === -1) indexB = Infinity;

    return indexA - indexB;
  });

  return array;
}

function generateQuarters(startDate) {
  const quarters = [];
  let currentDate = new Date(startDate);

  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth();
  const currentQuarter = Math.floor(currentMonth / 3) + 1;

  while (
    currentDate.getFullYear() < currentYear ||
    (currentDate.getFullYear() === currentYear &&
      Math.floor(currentDate.getMonth() / 3) + 1 <= currentQuarter)
  ) {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    let quarterNumber = Math.floor(month / 3) + 1;

    for (let i = quarterNumber; i <= 4; i++) {
      const quarterStartMonth = (i - 1) * 3;
      const quarterEndMonth = quarterStartMonth + 2;

      const dateFrom = new Date(year, quarterStartMonth, 1);
      const dateTo = new Date(year, quarterEndMonth + 1, 0); // The 0th day of the next month is the last day of the current month

      quarters.push({
        name: `Q${i}-${year}`,
        dateFrom: new Date(getUtcDateString(dateFrom)),
        dateTo: new Date(getUtcDateString(dateTo)),
      });

      if (i === 4) {
        currentDate = new Date(year + 1, 0, 1); // Move to the next year after Q4
        break;
      }
    }
  }

  console.log(
    `Calculated quarters '${quarters.map((q) => q.name).join(", ")}'`
  );
  return quarters;
}

function sendEmailNotifications(error, to) {
  const errorsBody = `There was an error while processing Strategic Reports:\n\n${error.message}\n\n${error.stack}}`;
  MailApp.sendEmail(
    to.join(","),
    `[ALERT] Managerial Report Error ${new Date().toISOString()}`,
    errorsBody,
    {
      name: "Managerial Report Automatization",
      noReply: true,
    }
  );
}

/**
 * Gets the ISO week number for a given date
 * @param {Date} date - The date to get the week number for
 * @returns {number} ISO week number (1-53)
 */
function getISOWeek(date) {
  const target = new Date(date);

  // Find Thursday of current week (ISO weeks start on Monday)
  target.setDate(target.getDate() - ((target.getDay() + 6) % 7) + 3);

  // Get first day of the year
  const firstDay = new Date(target.getFullYear(), 0, 1);

  // Calculate full weeks between first day and target Thursday
  // Using getTime() to explicitly convert to timestamps before subtraction
  const dayNumber = Math.floor(
    (target.getTime() - firstDay.getTime()) / (24 * 60 * 60 * 1000)
  );

  // Return week number
  return Math.floor((dayNumber - ((firstDay.getDay() + 6) % 7) + 10) / 7);
}
