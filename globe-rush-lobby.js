/* HUMANITY · Globe Rush lobby controls
   The shared visible size selector drives both existing matchmaking inputs. */
(() => {
  const GROUPS = {
    duel: '1V1 · 2 PLAYERS',
    three: '3 PLAYERS',
    small: '4–6 PLAYERS',
    large: '8–10 PLAYERS'
  };

  const initGroupSizePicker = () => {
    const picker = document.querySelector('[data-group-size-control="queue"]');
    if (!picker) return;
    const selects = ['quick-group', 'ranked-group']
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    const buttons = Array.from(picker.querySelectorAll('[data-group-value]'));
    const readout = document.getElementById('queue-player-label');
    if (selects.length !== 2 || buttons.length !== 4) return;

    let syncing = false;
    const sync = (preferredValue) => {
      if (syncing) return;
      syncing = true;
      const value = GROUPS[preferredValue] ? preferredValue :
        (GROUPS[selects[0].value] ? selects[0].value : 'small');

      selects.forEach((select) => {
        if (select.value !== value) {
          select.value = value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      buttons.forEach((button) => {
        const selected = button.getAttribute('data-group-value') === value;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
      if (readout) readout.textContent = GROUPS[value];
      syncing = false;
    };

    picker.addEventListener('click', (event) => {
      const button = event.target.closest('[data-group-value]');
      if (!button || !picker.contains(button) || button.disabled) return;
      sync(button.getAttribute('data-group-value'));
    });

    selects.forEach((select) => {
      select.addEventListener('change', () => sync(select.value));
      select.addEventListener('input', () => sync(select.value));
    });
    sync();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGroupSizePicker, { once: true });
  } else {
    initGroupSizePicker();
  }
})();