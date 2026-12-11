// Live updates for the private report page, and the copy button.
(() => {
  const live = document.getElementById('live');
  const status = document.getElementById('status');
  if (live && status) {
    const url = `/api/runs/${encodeURIComponent(live.dataset.run)}?k=${encodeURIComponent(live.dataset.key)}`;
    let last = '';
    const tick = async () => {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (r.ok) {
          const data = await r.json();
          if (data.html !== last) {
            last = data.html;
            status.innerHTML = data.html; // server-rendered and escaped
          }
        }
      } catch {}
    };
    setInterval(tick, 3000);
  }
  for (const b of document.querySelectorAll('button.copy')) {
    b.addEventListener('click', async () => {
      const el = document.getElementById(b.dataset.copy);
      try {
        await navigator.clipboard.writeText(el.textContent);
        b.textContent = 'Copied';
        setTimeout(() => (b.textContent = 'Copy task'), 1500);
      } catch {}
    });
  }
})();
