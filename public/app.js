async function api(url, { method = 'GET', body, headers = {} } = {}) {
    const h = { ...headers };
    const hasBody = body !== undefined;
    if (hasBody) h['Content-Type'] = 'application/json';
    try {
        const res = await fetch(url, {
            method,
            headers: h,
            credentials: 'same-origin',
            ...(hasBody ? { body: JSON.stringify(body) } : {})
        });
        const json = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, json };
    } catch {
        return { ok: false, status: 0, json: { message: 'Le serveur ne répond pas, réessayez dans un instant.' } };
    }
}

function show(el, text, type = 'error') {
    el.textContent = text || '';
    el.className = 'msg ' + type;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.hidden = !text;
    if (text) el.scrollIntoView({ block: 'nearest' });
}

async function submitting(form, fn) {
    const b = form.querySelector('button[type=submit]');
    b.disabled = true;
    try { await fn(); } finally { b.disabled = false; }
}

function safeNext(fallback) {
    const next = new URLSearchParams(location.search).get('next');
    if (!next || /[\u0000-\u001f\u007f]/.test(next) || !/^\/(?![/\\])/.test(next)) {
        return fallback;
    }
    try {
        const target = new URL(next, location.origin);
        if (target.origin !== location.origin) return fallback;
        const cleanPath = target.pathname.replace(/\/+$/, '') || '/';
        if (cleanPath === '/login' || cleanPath === '/api' || cleanPath.startsWith('/api/')) {
            return fallback;
        }
        return target.pathname + target.search + target.hash;
    } catch {
        return fallback;
    }
}

function sessionExpired() {
    location.replace('/login?msg=expired&next=' + encodeURIComponent(location.pathname + location.search));
}

function watchPasswordRules(input, list) {
    const rules = { length: v => v.length >= 10, digit: v => /\d/.test(v) };
    const update = () => {
        for (const li of list.querySelectorAll('li')) {
            li.classList.toggle('ok', rules[li.dataset.rule](input.value));
        }
    };
    input.addEventListener('input', update);
    update();
}

function clearPasswords(form) {
    for (const i of form.querySelectorAll('input[type=password]')) {
        i.value = '';
        i.dispatchEvent(new Event('input'));
    }
}