/* HUMANITY · Globe Rush lobby controls
   Existing selects remain the matchmaking source of truth for app.js. */
(() => {
  const initGroupSizePickers = () => {
    document.querySelectorAll('[data-group-size-control]').forEach((picker) => {
      const source = document.getElementById(picker.getAttribute('data-group-size-control'));
      if (!source) return;

      const buttons = Array.from(picker.querySelectorAll('[data-group-value]'));
      const sync = () => buttons.forEach((button) => {
        const selected = button.getAttribute('data-group-value') === source.value;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });

      picker.addEventListener('click', (event) => {
        const button = event.target.closest('[data-group-value]');
        if (!button || !picker.contains(button) || button.disabled) return;
        const value = button.getAttribute('data-group-value');
        if (!Array.from(source.options).some((option) => option.value === value)) return;
        source.value = value;
        source.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      });

      source.addEventListener('change', sync);
      sync();
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGroupSizePickers, { once: true });
  } else {
    initGroupSizePickers();
  }
})();