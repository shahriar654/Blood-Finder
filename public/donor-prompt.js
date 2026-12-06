(() => {
  const dialog = document.querySelector('#donor-prompt');
  if (!dialog || typeof dialog.showModal !== 'function') return;

  const closeButton = dialog.querySelector('.donor-prompt-close');
  const laterButton = dialog.querySelector('[data-dismiss]');

  function dismiss() {
    if (dialog.open) dialog.close();
  }

  function showInvitation() {
    if (!dialog.open) dialog.showModal();
  }

  closeButton.addEventListener('click', dismiss);
  laterButton.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    dismiss();
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dismiss();
  });

  // Keep the invitation behind the security gate, then show it after verified entry.
  if (document.querySelector('#verification-gate')) {
    window.addEventListener('bloodlink:entry-verified', showInvitation, { once: true });
  } else {
    showInvitation();
  }
})();
