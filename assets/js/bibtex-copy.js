(() => {
  for (const box of document.querySelectorAll('.bibtex-box')) {
    const button = box.querySelector('.bibtex-copy-btn');
    const citation = box.querySelector('.bibtex-content');
    if (!button || !citation) continue;
    const text = citation.textContent.trim();
    if (!text) continue;

    const download = box.querySelector('[data-bib-download]');
    if (download) {
      download.href = 'data:application/x-bibtex;charset=utf-8,' + encodeURIComponent(text + '\n');
      download.hidden = false;
    }

    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    status.className = 'bibtex-status';
    button.parentElement.before(status);
    const original = button.innerHTML;
    let timer;
    button.hidden = false;

    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true;
      clearTimeout(timer);
      status.textContent = '';
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        // Leave the visible citation selected if the browser also blocks legacy copy.
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(citation);
        selection.removeAllRanges();
        selection.addRange(range);
        try {
          copied = document.execCommand('copy');
        } catch {
          copied = false;
        }
        if (copied) selection.removeAllRanges();
      } finally {
        button.disabled = false;
      }

      if (!copied) {
        button.innerHTML = original;
        status.className = 'bibtex-status';
        status.textContent = 'BibTeX selected. Use the Copy command on your device.';
        return;
      }
      status.className = 'visually-hidden';
      status.textContent = 'BibTeX copied.';
      button.textContent = 'Copied!';
      timer = setTimeout(() => {
        button.innerHTML = original;
        status.textContent = '';
      }, 1800);
    });
  }
})();
