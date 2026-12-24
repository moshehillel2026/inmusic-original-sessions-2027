const form = document.getElementById('form');
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.getElementById('error');
  const button = form.querySelector('button');
  error.textContent = '';
  button.disabled = true;
  try {
    const response = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: document.getElementById('key').value }) });
    if (response.ok) { location.replace('/'); return; }
    error.textContent = (await response.json()).error;
  } catch { error.textContent = 'אין חיבור לשרת. נסו שוב.'; }
  button.disabled = false;
});
