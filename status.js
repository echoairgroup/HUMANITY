'use strict';

(() => {
  const API_ROOT = 'https://humanity-api-jyk5.onrender.com/api';
  const $ = selector => document.querySelector(selector);
  const refreshButton = $('#status-refresh');
  let checking = false;

  function setCard(id, state, value, detail) {
    const card = $('#' + id);
    if (!card) return;
    card.dataset.state = state;
    const valueNode = card.querySelector('.status-value');
    const detailNode = card.querySelector('p');
    if (valueNode) valueNode.textContent = value;
    if (detailNode) detailNode.textContent = detail;
  }

  async function requestJson(path, extraHeaders = {}) {
    const response = await fetch(API_ROOT + path, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...extraHeaders },
      signal: AbortSignal.timeout(12000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok !== true) {
      throw new Error(payload.error || 'HTTP ' + response.status);
    }
    return payload;
  }

  async function refreshStatus() {
    if (checking) return;
    checking = true;
    if (refreshButton) refreshButton.disabled = true;
    const summary = $('#status-summary');
    summary.dataset.state = 'checking';
    $('#status-summary-text').textContent = 'Checking HUMANITY services…';
    setCard('status-api', 'checking', 'Checking', 'Contacting the game API…');
    setCard('status-database', 'checking', 'Checking', 'Waiting for the database response…');
    setCard('status-daily', 'checking', 'Checking', "Checking today's shared edition…");

    let health = null;
    let daily = null;
    let apiError = null;
    try {
      health = await requestJson('/health');
    } catch (error) {
      apiError = error;
    }

    if (!health) {
      setCard('status-api', 'down', 'Unavailable', apiError.message);
      setCard('status-database', 'unknown', 'Unknown', 'The database could not be checked because the API did not respond.');
      setCard('status-daily', 'unknown', 'Unknown', "Today's Atlas Daily edition could not be checked.");
      $('#status-rooms').textContent = 'Unknown';
      summary.dataset.state = 'down';
      $('#status-summary-text').textContent = 'Some HUMANITY services could not be reached.';
    } else {
      setCard('status-api', 'up', 'Operational', 'The API responded successfully.');
      setCard('status-database', health.database === true ? 'up' : 'down',
        health.database === true ? 'Connected' : 'Unavailable',
        health.database === true ? 'The API completed its database health query.' : 'The API is responding, but its database check failed.');
      $('#status-rooms').textContent = Number.isFinite(Number(health.activeRooms)) ? String(health.activeRooms) : '—';

      try {
        daily = await requestJson('/daily/current');
        const today = new Date().toISOString().slice(0, 10);
        const ready = daily.date === today && daily.questionCount === 7 &&
          Array.isArray(daily.questions) && daily.questions.length === 7;
        setCard('status-daily', ready ? 'up' : 'degraded',
          ready ? 'Published' : 'Needs attention',
          ready ? 'The shared ' + daily.date + ' edition contains seven questions.' :
            'Received ' + String(daily.date || 'no date') + ' with ' + String(daily.questionCount || 0) + ' questions.');
      } catch (error) {
        setCard('status-daily', 'down', 'Unavailable', error.message);
      }

      const healthy = health.database === true && daily &&
        daily.date === new Date().toISOString().slice(0, 10) &&
        daily.questionCount === 7 && Array.isArray(daily.questions) && daily.questions.length === 7;
      summary.dataset.state = healthy ? 'up' : 'degraded';
      $('#status-summary-text').textContent = healthy
        ? 'All checked HUMANITY services are operational.'
        : 'HUMANITY is responding, but one or more checks need attention.';
    }

    $('#status-checked').textContent = new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium', timeStyle: 'medium'
    }).format(new Date());
    checking = false;
    if (refreshButton) refreshButton.disabled = false;
  }

  if (refreshButton) refreshButton.addEventListener('click', refreshStatus);
  refreshStatus();
  window.setInterval(() => {
    if (!document.hidden) refreshStatus();
  }, 60000);
})();
