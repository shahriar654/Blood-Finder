(() => {
  const dialog = document.querySelector('#donor-prompt');
  if (!dialog || typeof dialog.showModal !== 'function') return;

  const closeButton = dialog.querySelector('.donor-prompt-close');
  const laterButton = dialog.querySelector('[data-dismiss]');

  function dismiss() {
    if (dialog.open) dialog.close();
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

  // Show the invitation each time the homepage is loaded, including refreshes.
  dialog.showModal();
})();
