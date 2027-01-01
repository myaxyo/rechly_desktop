// Line icons (ui/icons.js) for buttons and headings; never inside printed documents.
    const icon = (name, opts) => (window.RechlyIcons ? window.RechlyIcons.icon(name, opts) : '');

// ─── Model Registry (Multi-Tier Local AI Family) ───
    const RECHLY_MODEL_FAMILY = {
      '2b': {
        id: '2b',
        name: T('Rechly V6 (2B)'),
        tag: T('Aktuell'),
        modelIdentifier: 'jonprompter/rechly-v6-2b',
        paramSize: T('2B Parameter'),
        downloadSize: '2.0 GB',
        ramRequired: '~1.7 GB RAM',
        badge: T('Für Rechly trainiert'),
        description: T('Erstellt Rechnungsentwürfe aus einem Satz. Kann Fehler machen: Bitte jeden Entwurf prüfen. Keine Steuerberatung.'),
        recommendedFor: T('Macs mit Apple Silicon und PCs ab 8 GB RAM'),
        hfUrl: 'https://huggingface.co/jonprompter/rechly-v6-2b',
        minRamGb: 4,
      },
      '3b': {
        id: '3b',
        name: T('Rechly-DE-3B'),
        tag: T('Älter'),
        modelIdentifier: 'jonprompter/rechly-de-3b',
        paramSize: T('3B Parameter'),
        downloadSize: '1.93 GB',
        ramRequired: '~3.4 GB RAM',
        badge: T('Älteres Modell'),
        description: T('Älteres Modell, nicht für Rechly trainiert. Lizenz nur für Forschung und Tests, keine gewerbliche Nutzung.'),
        recommendedFor: T('Apple Silicon (M1–M4), Workstations, PCs mit ≥ 8 GB RAM'),
        hfUrl: 'https://huggingface.co/jonprompter/rechly-de-3b',
        minRamGb: 8,
        legacy: true,
      },
      '1.5b': {
        id: '1.5b',
        name: T('Rechly-DE-1.5B'),
        tag: T('Älter'),
        modelIdentifier: 'jonprompter/rechly-de-1.5b',
        paramSize: T('1.5B Parameter'),
        downloadSize: '986 MB',
        ramRequired: '~2.1 GB RAM',
        badge: T('Älteres Modell'),
        description: T('Älteres Modell, nicht für Rechly trainiert. Deutlich ungenauer als Rechly V6.'),
        recommendedFor: T('Laptops, Intel MacBooks, PCs mit 4–8 GB RAM, 1 GB VPS'),
        hfUrl: 'https://huggingface.co/jonprompter/rechly-de-1.5b',
        minRamGb: 4,
        legacy: true,
      },
      '0.5b': {
        id: '0.5b',
        name: T('Rechly-DE-0.5B'),
        tag: T('Älter'),
        modelIdentifier: 'jonprompter/rechly-de-0.5b',
        paramSize: T('0.5B Parameter'),
        downloadSize: '398 MB',
        ramRequired: '~0.9 GB RAM',
        badge: T('Älteres Modell'),
        description: T('Älteres Modell, nicht für Rechly trainiert. Deutlich ungenauer als Rechly V6.'),
        recommendedFor: T('Ältere Geräte, Thin Clients, Micro-Instanzen, RAM < 4 GB'),
        hfUrl: 'https://huggingface.co/jonprompter/rechly-de-0.5b',
        minRamGb: 2,
        legacy: true,
      },
    };

    const DEFAULT_TIER = '2b';

    /** Which Rechly model the AI settings point to. */
    const activeTierOf = (ai) =>
      ai?.selected_tier ||
      Object.values(RECHLY_MODEL_FAMILY).find(tier => ai?.ollama_model?.toLowerCase().includes(tier.modelIdentifier.split('/')[1]))?.id ||
      DEFAULT_TIER;

    /** The current model, plus older ones that are installed or still selected in the settings. */
    const offeredTiers = (installedTiers, selectedTier) =>
      Object.values(RECHLY_MODEL_FAMILY).filter(tier => !tier.legacy || installedTiers?.[tier.id] || tier.id === selectedTier);

    // ─── Desktop App State ───
    let currentStore = {
      company: {},
      invoices: [],
      clients: [],
      products: [],
      offers: [],
      expenses: [],
      aiSettings: {
        active_provider: 'ollama',
        ollama_host: 'http://localhost:11434',
        ollama_model: 'jonprompter/rechly-v6-2b',
        selected_tier: '2b',
        openai_key: '',
        openai_model: 'gpt-4o-mini',
        anthropic_key: '',
        anthropic_model: 'claude-3-5-sonnet-20241022',
        featured_model: 'jonprompter/rechly-v6-2b',
        ollama_url: 'https://ollama.com/jonprompter/rechly-v6-2b',
        hf_url: 'https://huggingface.co/jonprompter/rechly-v6-2b',
      }
    };
    let currentView = 'dashboard';
    let editingInvoiceId = null;
    let editingOfferId = null;
    let invoiceDraftPrefill = null;
    let editorDocType = 'invoice';
    /** Price entry of the open editor: 'net' (default) or 'gross' (prices incl. VAT, as on the web). */
    let editorPriceMode = 'net';
    /** § 13b UStG switch of the invoice editor (invoices only, never with § 19). */
    let editorReverseCharge = false;
    /** Why lines of the invoice in the editor carry 0 % MwSt. (null = not chosen yet). */
    let editorZeroVat = null;
    let editingClientId = null;
    let editingProductId = null;
    let editingExpenseId = null;
    let savingExpense = false;

    async function init() {
      if (window.rechly) {
        currentStore = await window.rechly.getStore();
        if (!currentStore.aiSettings) {
          currentStore.aiSettings = await window.rechly.getAiSettings();
        }
        updateSidebarCompany();
        updateBadges();
        showView('business');
        updateAiStatusPill();
        setupAutoUpdater();
        if (!currentStore.onboarding) await showOnboarding();
      }
    }

    // ─── Auto-Updater UI Logic ───
    let currentAppUpdate = null;
    let updateDownloadState = 'idle'; // 'idle' | 'downloading' | 'downloaded'

    function setupAutoUpdater() {
      if (!window.rechly || !window.rechly.onUpdateStatus) return;

      window.rechly.onUpdateStatus((info) => {
        if (info && info.available) {
          currentAppUpdate = info;
          showUpdateIndicator(info);
        }
      });

      window.rechly.onUpdateProgress((p) => {
        updateDownloadState = 'downloading';
        const progContainer = document.getElementById('update-progress-container');
        if (progContainer) progContainer.style.display = 'block';

        const bar = document.getElementById('update-progress-bar');
        const pct = document.getElementById('update-progress-pct');
        const spd = document.getElementById('update-progress-speed');
        const btn = document.getElementById('btn-update-action');

        if (bar) bar.style.width = `${p.percent}%`;
        if (pct) pct.innerText = `${p.percent}%`;
        if (spd) {
          const mbTransferred = (p.transferred / (1024 * 1024)).toFixed(1);
          const mbTotal = p.total > 0 ? (p.total / (1024 * 1024)).toFixed(1) : '?';
          const mbSec = (p.bytesPerSecond / (1024 * 1024)).toFixed(2);
          spd.innerText = `${mbTransferred} MB / ${mbTotal} MB (${mbSec} MB/s)`;
        }
        if (btn) {
          btn.disabled = true;
          btn.innerText = T('Wird geladen ({0}%)…', [p.percent]);
        }
      });
    }

    function showUpdateIndicator(info) {
      const pill = document.getElementById('update-indicator');
      if (!pill) return;
      pill.style.display = 'inline-flex';
      pill.innerHTML = `${icon('download')}<b>${T('Update v{0}', [esc(info.latestVersion)])}</b>`;
      pill.title = T('Klicken, um Update v{0} zu installieren', [esc(info.latestVersion)]);
    }

    function openUpdateModal() {
      if (!currentAppUpdate) return;
      const modal = document.getElementById('modal-update');
      const title = document.getElementById('update-modal-title');
      const info = document.getElementById('update-modal-info');
      const btn = document.getElementById('btn-update-action');

      if (title) title.innerText = T('Update v{0} verfügbar', [currentAppUpdate.latestVersion || '']);

      let notesHtml = '';
      if (currentAppUpdate.releaseNotes) {
        notesHtml = `<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:10px 12px; margin-top:10px; max-height:160px; overflow-y:auto; font-size:12px; font-family:monospace; white-space:pre-wrap;">${esc(currentAppUpdate.releaseNotes)}</div>`;
      }

      if (info) {
        info.innerHTML = `
          <p style="margin-bottom:8px;">${T('Eine neue Version von')} <b>Rechly Desktop</b> ${T('ist bereit zur Installation:')}</p>
          <ul style="margin:0 0 10px 18px; padding:0; font-size:12px; color:#475569;">
            <li><b>${T('Aktuelle Version:')}</b> v${esc(currentAppUpdate.currentVersion)}</li>
            <li><b>${T('Neue Version:')}</b> <span style="color:#10b981; font-weight:700;">v${esc(currentAppUpdate.latestVersion)}</span></li>
          </ul>
          ${notesHtml}
          <p style="margin-top:10px; font-size:11px; color:#64748b;">
            ${icon('info') + T('Ihre lokalen Daten und Rechnungen bleiben bei diesem Update erhalten.')}
          </p>
        `;
      }

      if (btn) {
        if (updateDownloadState === 'downloaded') {
          btn.disabled = false;
          btn.innerText = T('Jetzt neu starten & installieren');
        } else if (updateDownloadState === 'downloading') {
          btn.disabled = true;
          btn.innerText = T('Wird heruntergeladen…');
        } else {
          btn.disabled = false;
          btn.innerText = T('Jetzt aktualisieren');
        }
      }

      if (modal) modal.style.display = 'flex';
    }

    async function handleUpdateAction() {
      const btn = document.getElementById('btn-update-action');
      if (updateDownloadState === 'downloaded') {
        if (btn) btn.disabled = true;
        await window.rechly.installUpdate();
        return;
      }

      if (!currentAppUpdate || !currentAppUpdate.downloadUrl) {
        if (currentAppUpdate?.releaseUrl) {
          window.open(currentAppUpdate.releaseUrl, '_blank');
        }
        return;
      }

      updateDownloadState = 'downloading';
      document.getElementById('update-progress-container').style.display = 'block';
      if (btn) {
        btn.disabled = true;
        btn.innerText = T('Lade herunter…');
      }

      try {
        const res = await window.rechly.downloadUpdate(currentAppUpdate.downloadUrl);
        if (res.success) {
          updateDownloadState = 'downloaded';
          document.getElementById('update-progress-label').innerText = T('Download abgeschlossen');
          document.getElementById('update-progress-speed').innerText = T('Bereit zur Installation.');
          if (btn) {
            btn.disabled = false;
            btn.innerText = T('Jetzt neu starten & installieren');
          }
          showToast(T('Update heruntergeladen! Klicken Sie auf "Installieren", um die Aktualisierung abzuschließen.'), 'success');
        } else {
          updateDownloadState = 'idle';
          if (btn) {
            btn.disabled = false;
            btn.innerText = T('Erneut versuchen');
          }
          showToast(T('Fehler beim Download: {0}', [res.error]), 'error');
        }
      } catch (err) {
        updateDownloadState = 'idle';
        if (btn) {
          btn.disabled = false;
          btn.innerText = T('Erneut versuchen');
        }
        showToast(T('Fehler: {0}', [err.message]), 'error');
      }
    }

    async function manualCheckForUpdates() {
      showToast(T('Suche nach Updates auf GitHub…'));
      try {
        const update = await window.rechly.checkForUpdates();
        if (update.available) {
          currentAppUpdate = update;
          showUpdateIndicator(update);
          openUpdateModal();
        } else if (update.error) {
          showToast(T('Hinweis: {0}', [update.error]), 'warning');
        } else {
          showToast(T('Sie nutzen bereits die neueste Version (v{0})!', [update.currentVersion]), 'success');
        }
      } catch (err) {
        showToast(T('Updatesuche fehlgeschlagen: {0}', [err.message]), 'error');
      }
    }

    let toastTimer;
    function showToast(message, type = 'success') {
      const toast = document.getElementById('toast');
      clearTimeout(toastTimer);
      toast.dataset.type = type;
      toast.innerText = message;
      toast.classList.add('show');
      toastTimer = setTimeout(() => toast.classList.remove('show'), type === 'success' ? 4000 : 7000);
    }

    function updateSidebarCompany() {
      const c = currentStore.company || {};
      const logoEl = document.getElementById('sidebar-company-logo');
      if (logoEl) {
        if (c.logo_base64) {
          logoEl.src = c.logo_base64;
          logoEl.style.display = 'block';
        } else {
          logoEl.style.display = 'none';
        }
      }
      document.getElementById('sidebar-company-name').innerText = c.name || T('Meine Firma');
      document.getElementById('sidebar-company-legal').innerText = c.legal_form || T('Einzelunternehmen');
    }

    function updateBadges() {
      document.getElementById('badge-invoices').innerText = (currentStore.invoices || []).length;
      document.getElementById('badge-offers').innerText = (currentStore.offers || []).length;
      document.getElementById('badge-clients').innerText = (currentStore.clients || []).length;
      document.getElementById('badge-products').innerText = (currentStore.products || []).length;
      document.getElementById('badge-expenses').innerText = (currentStore.expenses || []).length;
    }

    async function updateAiStatusPill() {
      if (!window.rechly) return;
      const pill = document.getElementById('ai-model-indicator');
      if (!pill) return;
      const settings = currentStore.aiSettings || {};
      const provider = settings.active_provider || 'ollama';

      pill.className = 'badge ai-pill';

      if (provider === 'openai') {
        pill.classList.add('active-openai');
        pill.innerHTML = `${icon('zap')}<b>OpenAI: ${settings.openai_model || 'gpt-4o-mini'}</b>`;
      } else if (provider === 'anthropic') {
        pill.classList.add('active-anthropic');
        pill.innerHTML = `${icon('cpu')}<b>${T('Claude:')} ${settings.anthropic_model?.includes('haiku') ? T('Haiku') : T('Sonnet')}</b>`;
      } else {
        pill.classList.add('active-ollama');
        const knownTier = Object.values(RECHLY_MODEL_FAMILY).find(tier => tier.modelIdentifier === settings.ollama_model?.toLowerCase().replace(/:latest$/, ''));
        const modelLabel = knownTier?.name || esc(settings.ollama_model || RECHLY_MODEL_FAMILY[DEFAULT_TIER].name);
        const offlineLabel = T('{0} (offline)', [modelLabel]);

        try {
          const res = await window.rechly.checkOllama(settings.ollama_host || 'http://localhost:11434');
          if (res.connected) {
            pill.innerHTML = `<span class="status-dot" aria-hidden="true"></span>${modelLabel}`;
          } else {
            pill.innerHTML = `<span class="status-dot off" aria-hidden="true"></span>${offlineLabel}`;
          }
        } catch {
          pill.innerHTML = `<span class="status-dot off" aria-hidden="true"></span>${offlineLabel}`;
        }
      }
    }

    // ─── Navigation ───
    function createNewInvoice() {
      editingInvoiceId = null;
      invoiceDraftPrefill = null;
      showView('create-invoice');
    }

    // ─── Invoice Status ───
    const INVOICE_STATUSES = [
      { value: 'draft', label: T('Entwurf') },
      { value: 'sent', label: T('Offen') },
      { value: 'paid', label: T('Bezahlt') },
    ];

    function normalizeInvoiceStatus(status) {
      return INVOICE_STATUSES.some(s => s.value === status) ? status : 'draft';
    }

    // Same rules as the web app: a draft can be issued (Offen) or marked paid; an issued
    // invoice never goes back to draft. "Bezahlt" can be undone for a payment marked by mistake.
    const INVOICE_STATUS_TRANSITIONS = { draft: ['sent', 'paid'], sent: ['paid'], paid: ['sent'] };
    const LOCKED_INVOICE_HINT = 'Versendete und bezahlte Rechnungen bleiben unverändert. Fehler korrigieren Sie über eine Gutschrift.';

    function isInvoiceLocked(inv) {
      return Boolean(inv) && normalizeInvoiceStatus(inv.status) !== 'draft';
    }

    /** Options for a status select. With `fromStatus` only the allowed next statuses are offered. */
    function invoiceStatusOptions(status, fromStatus) {
      const current = normalizeInvoiceStatus(status);
      const from = fromStatus === undefined ? null : normalizeInvoiceStatus(fromStatus);
      return INVOICE_STATUSES
        .filter(s => !from || s.value === from || INVOICE_STATUS_TRANSITIONS[from].includes(s.value))
        .map(s => `<option value="${s.value}" ${s.value === current ? 'selected' : ''}>${s.label}</option>`).join('');
    }

    function invoiceStatusSelect(inv) {
      const current = normalizeInvoiceStatus(inv.status);
      return `<select class="status-pill status-select status-${current}" title="${isInvoiceLocked(inv) ? T(LOCKED_INVOICE_HINT) : T('Status ändern')}" onchange="setInvoiceStatus('${inv.id}', this.value)">${invoiceStatusOptions(current, current)}</select>`;
    }

    /** `payment` ({ paid_at, with_skonto }) comes from the payment window; the user has confirmed the change there. */
    async function setInvoiceStatus(id, status, payment) {
      const inv = (currentStore.invoices || []).find(i => i.id === id);
      if (!payment && inv && normalizeInvoiceStatus(inv.status) === 'draft' && status !== 'draft') {
        const limitWarning = smallBusinessCrossingWarning(inv);
        const lockText = T('Rechnung {0} als {1} markieren? Danach bleibt sie unverändert und kann nicht mehr gelöscht werden. Fehler korrigieren Sie über eine Gutschrift.', [inv.invoice_number || '', INVOICE_STATUSES.find(s => s.value === status)?.label || status]);
        if (!confirm(limitWarning ? `${limitWarning}\n\n${lockText}` : lockText)) {
          showView(currentView);
          return;
        }
      }
      if (!payment && inv && status === 'paid' && normalizeInvoiceStatus(inv.status) !== 'paid') {
        showView(currentView);
        openPaymentModal(inv, details => setInvoiceStatus(id, status, details));
        return;
      }
      try {
        await window.rechly.updateInvoice(id, { status, ...payment });
        currentStore = await window.rechly.getStore();
        const label = INVOICE_STATUSES.find(s => s.value === status)?.label || status;
        showToast(T('Status geändert: {0}', [label]));
        showView(currentView);
      } catch (err) { showToast(err?.message || T('Status konnte nicht geändert werden.'), 'error'); }
    }

    /** Corrects the day of the payment; the invoice itself stays as issued. */
    function changePaymentDate(id) {
      const inv = (currentStore.invoices || []).find(i => i.id === id);
      if (!inv) return;
      openPaymentModal(inv, async ({ paid_at }) => {
        try {
          await window.rechly.updateInvoice(id, { paid_at });
          currentStore = await window.rechly.getStore();
          showToast(T('Zahlungsdatum geändert'));
          showView(currentView);
        } catch (err) { showToast(err?.message || T('Das Zahlungsdatum konnte nicht geändert werden.'), 'error'); }
      }, { alreadyPaid: true });
    }
    /** Small line under the status: the day of the payment. */
    function paidAtLine(inv) {
      return normalizeInvoiceStatus(inv.status) === 'paid' && inv.paid_at ? `<span class="cell-sub">${T('am {0}', [dateLabel(inv.paid_at)])}</span>` : '';
    }

    // ─── Skonto (rules: ui/skonto.js) ───
    /** The sentence printed on the invoice, in the document language. */
    function skontoSentence(inv) {
      const skonto = RechlySkonto.invoiceSkonto(inv);
      if (!skonto) return '';
      const values = [formatPercentLabel(skonto.percent), dateLabel(skonto.until), skonto.days, formatPdfAmount(skonto.amount), formatPdfAmount(skonto.payable)];
      return skonto.days === 1
        ? DT('{0} Skonto bei Zahlung bis {1} (innerhalb von {2} Tag): {3} Abzug, Zahlbetrag {4}.', values)
        : DT('{0} Skonto bei Zahlung bis {1} (innerhalb von {2} Tagen): {3} Abzug, Zahlbetrag {4}.', values);
    }
    /** Skonto line under the payment terms of a document: the offer, or on a paid invoice what was deducted. */
    function skontoLineHtml(inv) {
      if (activePreviewKind !== 'invoice') return '';
      let text = '';
      if (!isPaidInvoiceDocument(inv)) text = skontoSentence(inv);
      else if (RechlySkonto.skontoTaken(inv)) {
        const taken = RechlySkonto.skontoTaken(inv);
        text = DT('Mit Skonto bezahlt: {0} abgezogen, {1} erhalten.', [formatPdfAmount(taken), formatPdfAmount(invoiceDuePayable(inv) - taken)]);
      }
      return text ? `<br><span class="skonto-line">${esc(text)}</span>` : '';
    }
    /** Small line under the status: open Skonto period, or the amount deducted from the payment. */
    function skontoStatusLine(inv) {
      const taken = RechlySkonto.skontoTaken(inv);
      if (taken) return `<span class="cell-sub">${T('{0} Skonto abgezogen', [money(taken)])}</span>`;
      const skonto = normalizeInvoiceStatus(inv.status) === 'sent' ? RechlySkonto.invoiceSkonto(inv) : null;
      return skonto && skonto.until >= localToday()
        ? `<span class="cell-sub" title="${T('Zahlbetrag mit Skonto: {0}', [money(skonto.payable)])}">${T('Mit Skonto bis {0}', [dateLabel(skonto.until)])}</span>` : '';
    }

    let pendingPayment = null;
    /**
     * Asks for the day of the payment and, for an invoice with Skonto, whether it was deducted,
     * then calls `save` with both. On an invoice that is already paid only the day can change.
     */
    function openPaymentModal(inv, save, { alreadyPaid = false } = {}) {
      const skonto = alreadyPaid ? null : RechlySkonto.invoiceSkonto(inv);
      const number = inv.invoice_number || T('Ohne Nummer');
      pendingPayment = { skonto, save };
      document.getElementById('modal-payment-title').textContent = alreadyPaid ? T('Zahlungsdatum zu {0} ändern', [number]) : T('Zahlung zu {0} erfassen', [number]);
      document.getElementById('modal-payment-date').value = alreadyPaid ? inv.paid_at || '' : localToday();
      document.getElementById('modal-payment-save').textContent = alreadyPaid ? T('Datum speichern') : T('Als bezahlt speichern');
      document.getElementById('modal-payment-skonto').hidden = !skonto;
      const option = (value, label, amount, hint) => `<label class="payment-option"><input type="radio" name="payment-amount" value="${value}" ${value === 'full' ? 'checked' : ''} onchange="refreshPaymentModal()"><span class="payment-option-text"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><strong>${money(amount)}</strong></label>`;
      document.getElementById('modal-payment-options').innerHTML = skonto ? option('full', T('Voller Betrag'), skonto.due, '')
        + option('skonto', T('Mit {0} Skonto', [formatPercentLabel(skonto.percent)]), skonto.payable, T('{0} abgezogen, Frist bis {1}', [money(skonto.amount), dateLabel(skonto.until)])) : '';
      document.getElementById('modal-payment-save').disabled = false;
      document.getElementById('modal-payment').style.display = 'flex';
      refreshPaymentModal();
      (document.querySelector('#modal-payment-options input') || document.getElementById(alreadyPaid ? 'modal-payment-date' : 'modal-payment-save')).focus();
    }
    function paymentModalWithSkonto() {
      return document.querySelector('#modal-payment-options input:checked')?.value === 'skonto';
    }
    function refreshPaymentModal() {
      if (!pendingPayment) return;
      const until = pendingPayment.skonto?.until;
      const late = paymentModalWithSkonto() && document.getElementById('modal-payment-date').value > until;
      const note = document.getElementById('modal-payment-late');
      note.hidden = !late;
      note.textContent = late ? T('Die Skontofrist endete am {0}. Sie können die Zahlung trotzdem so erfassen.', [dateLabel(until)]) : '';
    }
    async function submitPayment() {
      const dateInput = document.getElementById('modal-payment-date');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) {
        dateInput.focus();
        return showToast(T('Bitte geben Sie das Zahlungsdatum an.'), 'error');
      }
      const button = document.getElementById('modal-payment-save');
      const { save } = pendingPayment;
      const payment = { paid_at: dateInput.value, with_skonto: paymentModalWithSkonto() };
      button.disabled = true;
      try {
        await save(payment);
        closeModal('modal-payment');
      } finally {
        button.disabled = false;
      }
    }

    let viewShownOnce = false;
    function showView(viewId) {
      if (!confirmDiscardSettings()) return;
      if (viewId !== 'create-invoice') {
        editingInvoiceId = null;
        invoiceDraftPrefill = null;
      }
      if (viewId !== 'create-offer') {
        editingOfferId = null;
      }
      const viewChanged = viewId !== currentView || !viewShownOnce;
      viewShownOnce = true;
      currentView = viewId;
      window.RechlyRowMenu?.close?.(false);
      document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
      const navId = viewId === 'create-offer' ? 'offers' : viewId === 'create-invoice' ? 'invoices' : viewId;
      const activeNav = document.getElementById(`nav-${navId}`) || Array.from(document.querySelectorAll('.nav-item')).find(el => el.innerText.toLowerCase().includes(viewId.replace('-', ' ')));
      document.querySelectorAll('.nav-item').forEach(el => el.removeAttribute('aria-current'));
      if (activeNav) { activeNav.classList.add('active'); activeNav.setAttribute('aria-current', 'page'); }

      const container = document.getElementById('content-container');
      container.onclick = null;
      container.onchange = null;
      // A page that opens rises in once; drawing the same page again (filter, saved record) does not.
      if (viewChanged) RechlyMotion.enter(container);
      if (viewId === 'worklog' || viewId === 'reports') Worklog.render(viewId);
      else if (viewId === 'calendar') Calendar.render();
      else if (['business','documents','projects','tasks'].includes(viewId)) Business.render(viewId);
      else if (viewId === 'dashboard') renderDashboardView(container);
      else if (viewId === 'invoices') renderInvoicesView(container);
      else if (viewId === 'create-invoice') renderCreateInvoiceView(container, 'invoice');
      else if (viewId === 'create-offer') renderCreateInvoiceView(container, 'offer');
      else if (viewId === 'clients') renderClientsView(container);
      else if (viewId === 'products') renderProductsView(container);
      else if (viewId === 'offers') renderOffersView(container);
      else if (viewId === 'expenses') renderExpensesView(container);
      else if (viewId === 'datev') renderDatevView(container);
      else if (viewId === 'tax') renderTaxView(container);
      else if (viewId === 'migration') renderMigrationView(container);
      else if (viewId === 'tools') renderToolsView(container);
      else if (viewId === 'settings') { renderSettingsView(container); StorageUI.renderStatus(); }
    }

    // ─── View 0: Startup Menu / Home Dashboard ───
    const money = value => {
      const n = Number(value);
      const safe = !Number.isFinite(n) || n === 0 ? 0 : n;
      return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(safe);
    };
    // PDF/preview display only (DIN 5008: 1.524,79 €). XML keeps dot decimals without grouping.
    const PDF_AMOUNT_FORMAT = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const PDF_QUANTITY_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });
    function formatPdfAmount(value) {
      const n = Number(value);
      const abs = Number.isFinite(n) ? PDF_AMOUNT_FORMAT.format(Math.abs(n)) : '0,00';
      if (abs === '0,00') return '0,00\u00a0€';
      return n < 0 ? `−${abs}\u00a0€` : `${abs}\u00a0€`;
    }
    function pdfRoundCents(n) {
      const r = Math.round((Number(n) + Number.EPSILON) * 100) / 100;
      return r === 0 || !Number.isFinite(r) ? 0 : r;
    }
    /** "19 %" with a non-breaking space (DIN 5008), "7,8 %" for fractional rates. */
    function formatPercentLabel(rate) {
      const n = Number(rate);
      return `${PDF_QUANTITY_FORMAT.format(Number.isFinite(n) ? n : 0)}\u00a0%`;
    }
    function formatPdfQuantity(value) {
      const n = Number(value);
      if (!Number.isFinite(n)) return esc(value ?? '');
      const formatted = PDF_QUANTITY_FORMAT.format(Math.abs(n));
      return n < 0 && formatted !== '0' ? `−${formatted}` : formatted;
    }
    const dateLabel = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value.split('-').reverse().join('.') : '—';
    /** Import previews: German date for ISO values, otherwise the text as read (escaped). */
    const dateOrRaw = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? dateLabel(value) : esc(value || '—');
    function localToday() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }
    /** Due date of a new invoice: its own payment terms text first, then the company's payment term in days. */
    function defaultInvoiceDueDate(issueDate, terms) {
      const start = /^\d{4}-\d{2}-\d{2}$/.test(issueDate || '') ? issueDate : localToday();
      return RechlyDocStyle.addIsoDays(start, RechlyDocStyle.documentPaymentDays(terms, currentStore.company));
    }
    /** Keeps an untouched due date in step with the invoice date and payment terms of the editor. */
    function refreshAutoDueDate() {
      const due = document.getElementById('inv-due');
      if (!due || due.dataset.auto !== '1' || editorDocType !== 'invoice') return;
      due.value = defaultInvoiceDueDate(document.getElementById('inv-date')?.value, document.getElementById('inv-terms')?.value);
    }
    function invoiceTotalPrepaid(inv) {
      if (!Array.isArray(inv?.prepayments) || !inv.prepayments.length) return 0;
      const sum = inv.prepayments.reduce((acc, p) => acc + (Number.isFinite(Number(p?.amount)) && Number(p.amount) > 0 ? Math.round((Number(p.amount) + Number.EPSILON) * 100) / 100 : 0), 0);
      return Math.round((sum + Number.EPSILON) * 100) / 100;
    }
    function invoiceDuePayable(inv) {
      const gross = Number(inv?.total_gross) || 0;
      const diff = Math.round(((gross - invoiceTotalPrepaid(inv)) + Number.EPSILON) * 100) / 100;
      return diff === 0 ? 0 : diff;
    }
    function signedGross(inv) {
      const gross = Number(inv?.total_gross) || 0;
      return inv?.document_type === 'credit_note' ? -Math.abs(gross) : gross;
    }
    /** Money that really arrived: a deducted Skonto is not part of it. */
    function receivedGross(inv) {
      return signedGross(inv) - RechlySkonto.skontoTaken(inv);
    }
    function isOverdue(inv) { return inv.document_type !== 'credit_note' && inv.status === 'sent' && inv.due_date && inv.due_date < localToday(); }
    function openInvoiceFilter(status) {
      invoiceFilter = status;
      listState.invoices.term = '';
      showView('invoices');
    }
    // ─── Dashboard (figures: ui/insights.js) ───
    /** German/English singular and plural without "1 Rechnungen". */
    const countText = (n, one, many) => (n === 1 ? T(one) : T(many, [n]));
    const invoiceCountText = n => countText(n, '1 Rechnung', '{0} Rechnungen');
    const MONTH_KEY_DATE = key => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
    const monthShort = key => new Intl.DateTimeFormat(uiLocale(), { month: 'short' }).format(MONTH_KEY_DATE(key)).replace('.', '');
    const monthLong = key => new Intl.DateTimeFormat(uiLocale(), { month: 'long', year: 'numeric' }).format(MONTH_KEY_DATE(key));
    const axisMoney = value => new Intl.NumberFormat('de-DE', value >= 100000 ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }).format(value) + ' €';

    /** Stacked columns: paid below, open above. Hover or focus shows the figures; the table has them all. */
    /** The columns themselves. Drawn 1:1 in pixels (width from the card), so text keeps its size. */
    function revenueChartSvg(series, W = 640, H = 240) {
      const layout = RechlyInsights.chartLayout(series, W, H);
      const grid = layout.ticks.map(t => `<line class="rev-grid" x1="${layout.pad.left}" x2="${W - layout.pad.right}" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}"/><text class="rev-tick" x="${layout.pad.left - 8}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end">${axisMoney(t.value)}</text>`).join('');
      const round = (x, y, w, h) => { const r = Math.min(4, h, w / 2); return `M${x},${y + h}V${y + r}a${r},${r} 0 0 1 ${r},${-r}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}V${y + h}Z`; };
      const cols = layout.columns.map((c, i) => {
        const m = series[i];
        const x = c.x.toFixed(1), w = c.width.toFixed(1);
        const paid = c.paid.height > 0.5 ? (c.open.height > 0.5
          ? `<rect class="rev-bar rev-paid" x="${x}" y="${c.paid.y.toFixed(1)}" width="${w}" height="${c.paid.height.toFixed(1)}"/>`
          : `<path class="rev-bar rev-paid" d="${round(c.x, c.paid.y, c.width, c.paid.height)}"/>`) : '';
        const open = c.open.height > 0.5 ? `<path class="rev-bar rev-open" d="${round(c.x, c.open.y, c.width, c.open.height)}"/>` : '';
        const label = monthShort(c.key) + (c.key.endsWith('-01') || i === 0 ? ` ${c.key.slice(2, 4)}` : '');
        return `<g class="rev-col" style="--i:${i}" tabindex="0" role="img" aria-label="${esc(T('{0}: bezahlt {1}, offen {2}', [monthLong(c.key), money(m.paid), money(m.open)]))}" data-month="${esc(monthLong(c.key))}" data-paid="${esc(money(m.paid))}" data-open="${esc(money(m.open))}" data-total="${esc(money(m.total))}" data-invoices="${m.count}">
          <rect class="rev-hit" x="${c.bandX.toFixed(1)}" y="${layout.pad.top}" width="${c.bandWidth.toFixed(1)}" height="${layout.plotH}"/>${paid}${open}
          <text class="rev-label" x="${(c.x + c.width / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(label)}</text></g>`;
      }).join('');
      return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${T('Umsatz pro Monat als Säulen')}">${grid}<line class="rev-base" x1="${layout.pad.left}" x2="${W - layout.pad.right}" y1="${layout.baseline}" y2="${layout.baseline}"/>${cols}</svg>`;
    }
    let revenueSeries = [];
    let revenueChartObserver = null;
    /** Redraws the columns at the width the card really has (first paint and when the window changes). */
    function fitRevenueChart() {
      const chart = document.querySelector?.('.rev-chart');
      const svg = chart?.querySelector?.('svg');
      const width = Math.round(chart?.clientWidth || 0);
      if (!svg || width < 200 || Math.abs(width - Number(svg.getAttribute('width'))) < 2) return;
      svg.outerHTML = revenueChartSvg(revenueSeries, width);
    }
    function revenueChartHtml(series) {
      revenueSeries = series;
      return `<div class="rev-chart" onmousemove="revenueChartHover(event)" onmouseleave="revenueChartHover(null)" onfocusin="revenueChartHover(event)" onfocusout="revenueChartHover(null)">
        ${revenueChartSvg(series)}
        <div class="rev-tip" role="status" hidden></div></div>
        <details class="rev-table"><summary>${T('Als Tabelle anzeigen')}</summary><div class="table-scroll"><table><thead><tr><th>${T('Monat')}</th><th class="numeric">${T('Bezahlt')}</th><th class="numeric">${T('Offen')}</th><th class="numeric">${T('Gesamt')}</th><th class="numeric">${T('Rechnungen')}</th></tr></thead><tbody>
        ${[...series].reverse().map(m => `<tr><td>${esc(monthLong(m.key))}</td><td class="numeric">${money(m.paid)}</td><td class="numeric">${money(m.open)}</td><td class="numeric">${money(m.total)}</td><td class="numeric">${m.count}</td></tr>`).join('')}</tbody></table></div></details>`;
    }
    function revenueChartHover(event) {
      const chart = document.querySelector('.rev-chart');
      const tip = chart?.querySelector('.rev-tip');
      if (!tip) return;
      const col = event?.target?.closest?.('.rev-col');
      chart.querySelectorAll('.rev-col.is-active').forEach(el => el.classList.remove('is-active'));
      if (!col) { tip.hidden = true; return; }
      col.classList.add('is-active');
      tip.innerHTML = `<b>${col.dataset.month}</b><span><i class="rev-key rev-key-paid"></i>${T('Bezahlt')}<em>${col.dataset.paid}</em></span><span><i class="rev-key rev-key-open"></i>${T('Offen')}<em>${col.dataset.open}</em></span><span class="rev-tip-total">${T('Gesamt')}<em>${col.dataset.total}</em></span><small>${invoiceCountText(Number(col.dataset.invoices))}</small>`;
      tip.hidden = false;
      const box = chart.getBoundingClientRect();
      const hit = col.querySelector('.rev-hit').getBoundingClientRect();
      const left = hit.left + hit.width / 2 - box.left;
      tip.style.left = `${Math.max(tip.offsetWidth / 2 + 4, Math.min(box.width - tip.offsetWidth / 2 - 4, left))}px`;
    }

    /** One row of "Zu erledigen": who and what is waiting, and the one button that moves it on. */
    function todoRowHtml(item) {
      const clients = currentStore.clients || [];
      const clientName = id => clients.find(c => c.id === id)?.name || T('Unbekannter Kunde');
      const smallBtn = (label, action, cls = 'btn-secondary', title = '') => `<button class="btn ${cls} btn-sm"${title ? ` title="${esc(title)}"` : ''} onclick="${action}">${esc(label)}</button>`;
      const row = (tone, iconName, title, number, state, amount, action, open) => `<li class="todo-item todo-${tone}"><span class="todo-icon">${icon(iconName)}</span><button type="button" class="todo-text" onclick="${open}"><b>${esc(title)}</b><small><span class="todo-state">${esc(state)}</span> · ${esc(number)}</small></button><span class="todo-amount">${money(amount)}</span>${action}</li>`;
      if (item.kind === 'offer-accepted' || item.kind === 'offer-expiring') {
        const offer = (currentStore.offers || []).find(o => o.id === item.id);
        if (!offer) return '';
        const number = offer.offer_number || T('Angebot');
        return item.kind === 'offer-accepted'
          ? row('good', 'check', clientName(offer.client_id), number, T('Angebot angenommen'), item.amount, smallBtn(T('Umwandeln'), `convertOffer('${offer.id}')`, 'btn-primary', T('In Rechnung umwandeln')), `previewOffer('${offer.id}')`)
          : row('info', 'clock', clientName(offer.client_id), number, item.days === 0 ? T('Angebot läuft heute ab') : countText(item.days, 'Angebot läuft morgen ab', 'Angebot läuft in {0} Tagen ab'), item.amount, smallBtn(T('Öffnen'), `previewOffer('${offer.id}')`), `previewOffer('${offer.id}')`);
      }
      const inv = (currentStore.invoices || []).find(i => i.id === item.id);
      if (!inv) return '';
      const number = inv.invoice_number || T('Ohne Nummer');
      const name = clientName(inv.client_id);
      if (item.kind === 'overdue') {
        const level = canDun(inv) ? dunningLevel(inv) + 1 : 0;
        const next = level ? T(DUNNING_TITLES[level]) : '';
        const action = next ? smallBtn(level === 1 ? T('Erinnern') : T('Mahnen'), `openDunningModal('${inv.id}')`, 'btn-secondary', T('{0} zu dieser Rechnung erstellen', [next])) : smallBtn(T('Als bezahlt'), `setInvoiceStatus('${inv.id}', 'paid')`);
        return row('warn', 'alert', name, number, countText(item.days, 'seit 1 Tag überfällig', 'seit {0} Tagen überfällig'), item.amount, action, `previewInvoice('${inv.id}')`);
      }
      if (item.kind === 'due-soon') return row('info', 'clock', name, number, item.days === 0 ? T('heute fällig') : countText(item.days, 'morgen fällig', 'in {0} Tagen fällig'), item.amount, smallBtn(T('Als bezahlt'), `setInvoiceStatus('${inv.id}', 'paid')`), `previewInvoice('${inv.id}')`);
      return row('muted', 'edit', name, number, T('Entwurf'), item.amount, smallBtn(T('Bearbeiten'), `editInvoice('${inv.id}')`), `editInvoice('${inv.id}')`);
    }

    function openClientInvoices(clientId) {
      const client = (currentStore.clients || []).find(c => c.id === clientId);
      invoiceFilter = 'all';
      listState.invoices.term = client?.name || '';
      showView('invoices');
    }

    function renderDashboardView(container) {
      const invoices = currentStore.invoices || [];
      const clients = currentStore.clients || [];
      const expenses = currentStore.expenses || [];
      const today = localToday();
      const paid = invoices.filter(i => i.status === 'paid' || (i.document_type === 'credit_note' && i.status !== 'draft'));
      const open = invoices.filter(i => i.document_type !== 'credit_note' && i.status === 'sent');
      const overdue = invoices.filter(isOverdue);
      const sum = list => list.reduce((n,i) => n + receivedGross(i), 0);
      const sumOpen = list => list.reduce((n,i) => n + invoiceDuePayable(i), 0);
      const recent = [...invoices].sort((a,b) => (b.created_at || 0) - (a.created_at || 0)).slice(0,5);
      const hour = new Date().getHours();
      const series = RechlyInsights.monthlyRevenue(invoices, today, 12);
      const thisMonth = series[series.length - 1];
      const trend = RechlyInsights.monthTrend(series);
      const todo = RechlyInsights.todoList(invoices, currentStore.offers || [], today, 6);
      const top = RechlyInsights.topClients(invoices, clients, today, 12, 5);
      const hasHistory = series.some(m => m.count > 0);
      const metric = (cls, action, label, value, sub) => `<button class="metric-card${cls}" onclick="${action}"><span class="metric-label">${label}</span><strong class="metric-value" data-count="${value}">${money(value)}</strong><span class="metric-sub">${sub}</span></button>`;
      const expenseTotal = expenses.reduce((n,e)=>n+(Number(e.amount_gross)||0),0);
      const trendChip = trend === null ? '' : `<span class="trend-chip ${trend >= 0 ? 'up' : 'down'}" title="${T('Vergleich mit dem Vormonat')}">${icon(trend >= 0 ? 'sortUp' : 'sortDown')}${trend > 0 ? '+' : ''}${trend} %</span>`;
      const firstSteps = `<aside class="card workflow-card"><div class="eyebrow">${T('NÄCHSTE SCHRITTE')}</div><h2>${T('Gut organisiert.')}</h2><p>${T('Von der ersten Anfrage bis zur fertigen Abrechnung.')}</p>
          <button class="workflow-action" onclick="createNewOffer()"><span>01</span><div><b>${T('Angebot erstellen')}</b><small>${T('Leistungen planen und kalkulieren')}</small></div><span>→</span></button>
          <button class="workflow-action" onclick="showNewClientModal()"><span>02</span><div><b>${T('Kunde anlegen')}</b><small>${T('Kontaktdaten zentral verwalten')}</small></div><span>→</span></button>
          <button class="workflow-action" onclick="showNewExpenseModal()"><span>03</span><div><b>${T('Ausgabe erfassen')}</b><small>${T('Geschäftsausgaben im Blick behalten')}</small></div><span>→</span></button>
          <div class="backup-note"><b>${T('Ihre Daten bleiben bei Ihnen.')}</b><p>${T('Erstellen Sie regelmäßig eine Sicherung auf einem separaten Laufwerk.')}</p><button class="btn btn-secondary btn-sm" onclick="openSettingsTab('data')">${T('Sicherung & Einstellungen →')}</button></div></aside>`;
      const topClients = `<aside class="card top-card"><div class="section-heading"><div><h2>${T('Größte Kunden')}</h2><p>${T('Letzte 12 Monate, brutto')}</p></div></div>
          ${top.length ? `<ol class="top-list">${top.map(row => `<li><button type="button" class="top-row" onclick="openClientInvoices('${row.client_id}')" title="${T('Rechnungen dieses Kunden anzeigen')}"><span class="top-name">${esc(row.name || T('Unbekannter Kunde'))}</span><span class="top-amount">${money(row.total)}</span><span class="share-bar" aria-hidden="true"><span style="width:${Math.max(3, Math.round(row.total / top[0].total * 100))}%"></span></span><small>${invoiceCountText(row.count)}</small></button></li>`).join('')}</ol>` : `<p class="muted-note">${T('Sobald Sie Rechnungen ausstellen, sehen Sie hier Ihre größten Kunden.')}</p>`}
          <div class="backup-note"><b>${T('Ihre Daten bleiben bei Ihnen.')}</b><p>${T('Erstellen Sie regelmäßig eine Sicherung auf einem separaten Laufwerk.')}</p><button class="btn btn-secondary btn-sm" onclick="openSettingsTab('data')">${T('Sicherung & Einstellungen →')}</button></div></aside>`;
      container.innerHTML = `
        <div class="page-header dashboard-heading"><div><div class="eyebrow">${T('IHR FINANZÜBERBLICK')}</div>
          <h1 class="page-title">${hour < 11 ? T('Guten Morgen') : hour < 18 ? T('Guten Tag') : T('Guten Abend')}, ${esc(currentStore.company?.name || T('willkommen'))}.</h1>
          <p class="page-subtitle">${T('Alles Wichtige auf einen Blick. Alle Beträge brutto, über den gesamten Datenbestand.')}</p></div>
          <button class="btn btn-primary" onclick="createNewInvoice()">${T('+ Neue Rechnung')}</button></div>
        <div class="metrics-grid">
          ${metric('', "openInvoiceFilter('paid')", T('Bezahlt'), sum(paid), countText(paid.length, '1 Dokument · Gutschriften abgezogen', '{0} Dokumente · Gutschriften abgezogen'))}
          ${metric('', "openInvoiceFilter('sent')", T('Offene Forderungen'), sumOpen(open), countText(open.length, '1 Rechnung · noch ausstehend', '{0} Rechnungen · noch ausstehend'))}
          ${metric(overdue.length ? ' attention' : '', "openInvoiceFilter('overdue')", T('Überfällig'), sumOpen(overdue), overdue.length ? countText(overdue.length, '1 Rechnung · Zahlung prüfen', '{0} Rechnungen · Zahlung prüfen') : T('Keine überfälligen Rechnungen'))}
          ${metric('', "showView('expenses')", T('Erfasste Ausgaben'), expenseTotal, countText(expenses.length, '1 Beleg im Überblick', '{0} Belege im Überblick'))}
        </div>
        ${smallBusinessMonitorHtml()}
        <div class="workspace-grid dash-grid"><section class="card revenue-card"><div class="section-heading"><div><h2>${T('Umsatz')}</h2><p>${T('Letzte 12 Monate · brutto nach Rechnungsdatum, ohne Entwürfe')}</p></div>
            <div class="revenue-now"><span>${esc(monthLong(thisMonth.key))}</span><strong>${money(thisMonth.total)}</strong>${trendChip}</div></div>
          ${hasHistory ? `<div class="rev-legend" aria-hidden="true"><span><i class="rev-key rev-key-paid"></i>${T('Bezahlt')}</span><span><i class="rev-key rev-key-open"></i>${T('Offen')}</span></div>${revenueChartHtml(series)}` : `<div class="empty-state chart-empty"><div class="empty-state-icon">${icon('chart')}</div><h3>${T('Noch kein Umsatz')}</h3><p>${T('Mit Ihrer ersten ausgestellten Rechnung entsteht hier Ihr Umsatzverlauf.')}</p></div>`}</section>
          <aside class="card todo-card"><div class="section-heading"><div><h2>${T('Zu erledigen')}</h2><p>${todo.total ? countText(todo.total, '1 Vorgang wartet auf Sie', '{0} Vorgänge warten auf Sie') : T('Nichts offen')}</p></div></div>
          ${todo.items.length ? `<ul class="todo-list">${todo.items.map(todoRowHtml).join('')}</ul>${todo.total > todo.items.length ? `<button class="btn btn-secondary btn-sm todo-more" onclick="openInvoiceFilter('all')">${T('Alle Rechnungen anzeigen →')}</button>` : ''}` : `<div class="empty-state todo-empty"><div class="empty-state-icon">${icon('check')}</div><h3>${T('Alles erledigt')}</h3><p>${T('Keine überfälligen Rechnungen, keine offenen Entwürfe.')}</p></div>`}</aside></div>
        <div class="workspace-grid"><section class="card recent-card"><div class="section-heading"><div><h2>${T('Letzte Rechnungen')}</h2><p>${T('Ihre zuletzt erstellten Dokumente')}</p></div><button class="btn btn-secondary btn-sm" onclick="openInvoiceFilter('all')">${T('Alle anzeigen →')}</button></div>
          <div class="table-scroll"><table><thead><tr><th>${T('Rechnung / Kunde')}</th><th>${T('Fälligkeit')}</th><th class="numeric">${T('Betrag')}</th><th>${T('Status')}</th></tr></thead><tbody>
          ${recent.map(i=>`<tr class="row-link" data-open="invoice:${i.id}"><td><button class="text-button" onclick="editInvoice('${i.id}')">${esc(i.invoice_number || T('Ohne Nummer'))}</button>${i.document_type === 'credit_note' ? (' <span class="badge" style="background:#fef3c7;color:#92400e;font-size:10px;padding:1px 6px;border-radius:4px;">' + T('Gutschrift') + '</span>') : ''}<span class="cell-sub">${esc(clients.find(c=>c.id===i.client_id)?.name || T('Unbekannter Kunde'))}</span></td><td class="${isOverdue(i)?'overdue-text':''}">${dateLabel(i.due_date)}${isOverdue(i)?('<span class="cell-sub">' + T('Überfällig') + '</span>'):''}</td><td class="numeric">${money(signedGross(i))}</td><td>${invoiceStatusSelect(i)}</td></tr>`).join('') || ('<tr><td colspan="4"><div class="empty-state"><div class="empty-state-icon">' + icon('receipt') + '</div><h3>' + T('Platz für Ihre erste Rechnung') + '</h3><p>' + T('Legen Sie einen Kunden an und erfassen Sie Ihre Leistungen.') + '</p><button class="btn btn-primary" onclick="createNewInvoice()">' + T('Rechnung erstellen') + '</button></div></td></tr>')}
          </tbody></table></div></section>
          ${invoices.length < 3 ? firstSteps : topClients}</div>`;
      RechlyMotion.countUp(container, money);
      fitRevenueChart();
      if (typeof ResizeObserver === 'function') {
        revenueChartObserver?.disconnect();
        const chart = document.querySelector?.('.rev-chart');
        if (chart) { revenueChartObserver = new ResizeObserver(() => fitRevenueChart()); revenueChartObserver.observe(chart); }
      }
    }

    // ─── Sequential Numbering & Template Helpers ───
    function formatInvoiceNumberString(pattern, counter, date = new Date()) {
      const p = (pattern || 'RE-{YYYY}-{###}').trim();
      const year = date.getFullYear();
      const yy = String(year).slice(-2);
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');

      let result = p
        .replace(/\{YYYY\}/g, String(year))
        .replace(/\{YY\}/g, yy)
        .replace(/\{MM\}/g, month)
        .replace(/\{DD\}/g, day);

      const hashMatch = result.match(/\{(#+)\}/);
      if (hashMatch) {
        result = result.replace(hashMatch[0], String(counter).padStart(hashMatch[1].length, '0'));
      } else if (/\{NR\}|\{COUNTER\}/i.test(result)) {
        result = result.replace(/\{NR\}|\{COUNTER\}/gi, String(counter));
      } else {
        const sep = result.endsWith('-') || result.endsWith('/') ? '' : '-';
        result = `${result}${sep}${String(counter).padStart(3, '0')}`;
      }
      return result;
    }

    function getCalculatedNextInvoiceNumber(date = new Date()) {
      const comp = currentStore.company || {};
      const pattern = (comp.invoice_number_pattern || comp.invoice_number_prefix || 'RE-{YYYY}-{###}').trim();
      const year = date.getFullYear();
      const yy = String(year).slice(-2);

      let regexStr = pattern
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\\\{YYYY\\\}/g, String(year))
        .replace(/\\\{YY\\\}/g, yy)
        .replace(/\\\{MM\\\}/g, '\\d{2}')
        .replace(/\\\{DD\\\}/g, '\\d{2}')
        .replace(/\\\{#+\\\}/g, '(\\d+)')
        .replace(/\\\{NR\\\}|\\\{COUNTER\\\}/gi, '(\\d+)');

      if (!regexStr.includes('(\\d+)')) {
        regexStr = `${regexStr}[-/]?(\\d+)`;
      }
      const regex = new RegExp(`^${regexStr}$`);

      let maxExisting = 0;
      for (const inv of (currentStore.invoices || [])) {
        if (!inv.invoice_number || inv.document_type === 'credit_note') continue;
        const m = inv.invoice_number.trim().match(regex);
        if (m && m[1]) {
          const val = parseInt(m[1], 10);
          if (Number.isSafeInteger(val) && val > maxExisting) maxExisting = val;
        }
      }

      const configuredCounter = comp.next_invoice_number || comp.nextInvoiceNumber || 1;
      const nextCounter = Math.max(configuredCounter, maxExisting + 1);

      return formatInvoiceNumberString(pattern, nextCounter, date);
    }

    function getCalculatedNextCreditNoteNumber(date = new Date()) {
      const year = date.getFullYear();
      const pattern = 'GS-{YYYY}-{###}';
      const regex = new RegExp(`^GS-${year}-(\\d+)$`);
      let maxExisting = 0;
      for (const inv of (currentStore.invoices || [])) {
        const m = (inv.invoice_number || '').trim().match(regex);
        if (m && m[1]) {
          const val = parseInt(m[1], 10);
          if (Number.isSafeInteger(val) && val > maxExisting) maxExisting = val;
        }
      }
      return formatInvoiceNumberString(pattern, maxExisting + 1, date);
    }

    function createCreditNoteFromInvoice(id) {
      const source = (currentStore.invoices || []).find(inv => inv.id === id);
      if (!source) {
        showToast(T('Rechnung nicht gefunden.'), 'error');
        return;
      }
      editingInvoiceId = null;
      editorDocType = 'invoice';
      const today = localToday();
      invoiceDraftPrefill = {
        document_type: 'credit_note',
        client_id: source.client_id || '',
        invoice_number: getCalculatedNextCreditNoteNumber(),
        preceding_invoice_number: source.invoice_number || '',
        preceding_invoice_date: source.issue_date || '',
        issue_date: today,
        due_date: today,
        delivery_date: source.delivery_date || '',
        delivery_date_until: source.delivery_date_until || '',
        status: 'draft',
        notes: source.notes || '',
        payment_terms: DT('Gutschrift zu Rechnung {0}.', [source.invoice_number || '']),
        ...(typeof source.intro_text === 'string' ? { intro_text: source.intro_text } : {}),
        ...(source.purchase_order_ref ? { purchase_order_ref: source.purchase_order_ref } : {}),
        ...(source.project_ref ? { project_ref: source.project_ref } : {}),
        ...(source.contract_ref ? { contract_ref: source.contract_ref } : {}),
        ...(source.buyer_reference ? { buyer_reference: source.buyer_reference } : {}),
        ...(source.delivery_note_ref ? { delivery_note_ref: source.delivery_note_ref } : {}),
        ...(source.reverse_charge === true ? { reverse_charge: true } : {}),
        ...(source.e_invoice?.zero_vat ? { zero_vat: source.e_invoice.zero_vat } : {}),
        price_mode: RechlyPrice.normalizePriceMode(source.price_mode),
        items: (source.items || []).map(it => ({
          description: it.description || '',
          ...(it.long_description ? { long_description: it.long_description } : {}),
          quantity: it.quantity || 1,
          unit_of_measure: it.unit_of_measure || T('Stunde'),
          price: it.price || 0,
          tax_rate_percent: it.tax_rate_percent !== undefined ? it.tax_rate_percent : (currentStore.company?.is_small_business ? 0 : 19),
          discount_percent: it.discount_percent || 0,
          ...(it.is_discount ? { is_discount: true } : {}),
          delivery_date: it.delivery_date || '',
          delivery_date_until: it.delivery_date_until || '',
        })),
      };
      showView('create-invoice');
      showToast(T('Gutschrift zu Rechnung {0} vorbereitet.', [source.invoice_number || '']));
    }

    function formatServicePeriod(start, end) {
      if (!start && !end) return '';
      if (start && end && start !== end) {
        return `${dateLabel(start)} – ${dateLabel(end)}`;
      }
      return dateLabel(start || end);
    }

    async function duplicateInvoice(id) {
      const source = (currentStore.invoices || []).find(inv => inv.id === id);
      if (!source) {
        showToast(T('Rechnung nicht gefunden.'), 'error');
        return;
      }
      editingInvoiceId = null;
      editorDocType = 'invoice';

      const nextNum = getCalculatedNextInvoiceNumber();
      invoiceDraftPrefill = {
        client_id: source.client_id || '',
        invoice_number: nextNum,
        issue_date: localToday(),
        due_date: defaultInvoiceDueDate(localToday(), source.payment_terms),
        delivery_date: source.delivery_date || '',
        delivery_date_until: source.delivery_date_until || '',
        status: 'draft',
        notes: source.notes || '',
        payment_terms: source.payment_terms || currentStore.company?.payment_terms_default || '',
        skonto_percent: source.skonto_percent,
        skonto_days: source.skonto_days,
        ...(typeof source.intro_text === 'string' ? { intro_text: source.intro_text } : {}),
        ...(source.purchase_order_ref ? { purchase_order_ref: source.purchase_order_ref } : {}),
        ...(source.project_ref ? { project_ref: source.project_ref } : {}),
        ...(source.contract_ref ? { contract_ref: source.contract_ref } : {}),
        ...(source.buyer_reference ? { buyer_reference: source.buyer_reference } : {}),
        ...(source.reverse_charge === true ? { reverse_charge: true } : {}),
        ...(source.e_invoice?.zero_vat ? { zero_vat: source.e_invoice.zero_vat } : {}),
        price_mode: RechlyPrice.normalizePriceMode(source.price_mode),
        items: (source.items || []).map(it => ({
          description: it.description || '',
          ...(it.long_description ? { long_description: it.long_description } : {}),
          quantity: it.quantity || 1,
          unit_of_measure: it.unit_of_measure || T('Stunde'),
          price: it.price || 0,
          tax_rate_percent: it.tax_rate_percent !== undefined ? it.tax_rate_percent : (currentStore.company?.is_small_business ? 0 : 19),
          discount_percent: it.discount_percent || 0,
          ...(it.is_discount ? { is_discount: true } : {}),
          delivery_date: it.delivery_date || '',
          delivery_date_until: it.delivery_date_until || '',
        })),
      };
      showView('create-invoice');
      showToast(T('Rechnung {0} als neuer Entwurf dupliziert.', [source.invoice_number || '']));
    }

    function showTemplateModal() {
      const templates = currentStore.invoiceTemplates || [];
      const existingModal = document.getElementById('template-modal-overlay');
      if (existingModal) existingModal.remove();

      const modal = document.createElement('div');
      modal.id = 'template-modal-overlay';
      modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.6); display:flex; align-items:center; justify-content:center; z-index:10000; padding:20px;';

      const rows = templates.map(t => {
        const client = (currentStore.clients || []).find(c => c.id === t.client_id);
        const count = (t.items || []).length;
        const totalEst = (t.items || []).reduce((sum, it) => sum + (it.quantity || 0) * (it.price || 0), 0);
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 14px; border-bottom:1px solid #e2e8f0;">
            <div>
              <div style="font-weight:700; font-size:14px; color:#0f172a;">${esc(t.name)}</div>
              <div style="font-size:12px; color:#64748b;">${client ? esc(client.name) + ' · ' : ''}${T('{0} Position(en) · ca. {1} netto', [count, money(totalEst)])}</div>
            </div>
            <div style="display:flex; gap:8px;">
              <button class="btn btn-primary btn-sm" onclick="createInvoiceFromTemplate('${t.id}')">${T('Verwenden →')}</button>
              <button class="btn btn-danger-outline btn-sm" onclick="deleteTemplate('${t.id}')">${T('Löschen')}</button>
            </div>
          </div>
        `;
      }).join('');

      modal.innerHTML = `
        <div class="card" style="width:100%; max-width:550px; max-height:85vh; display:flex; flex-direction:column; padding:24px; background:#fff; border-radius:12px; box-shadow:0 20px 25px -5px rgba(0,0,0,0.1);">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
            <h3 style="margin:0; font-size:17px; font-weight:800; color:#0f172a;">${icon('file') + T('Rechnungsvorlagen')}</h3>
            <button class="btn btn-secondary btn-sm" onclick="closeTemplateModal()" aria-label="${T('Schließen')}">${icon('x')}</button>
          </div>
          <p style="font-size:13px; color:#475569; margin:0 0 16px 0;">
            ${T('Wählen Sie eine Vorlage aus, um direkt eine neue Rechnung mit vordefinierten Positionen und Kundendaten zu erstellen.')}
          </p>
          <div style="overflow-y:auto; flex:1; max-height:50vh; border:1px solid #e2e8f0; border-radius:8px; margin-bottom:16px;">
            ${templates.length ? rows : ('<div style="padding:32px 16px; text-align:center; color:#94a3b8; font-size:13px;">' + T('Noch keine Vorlagen gespeichert.') + '<br>' + T('Speichern Sie eine Vorlage direkt beim Erstellen einer Rechnung über den Button „Als Vorlage speichern“.') + '</div>')}
          </div>
          <div style="display:flex; justify-content:flex-end;">
            <button class="btn btn-secondary" onclick="closeTemplateModal()">${T('Schließen')}</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    function closeTemplateModal() {
      const el = document.getElementById('template-modal-overlay');
      if (el) el.remove();
    }

    async function deleteTemplate(tplId) {
      if (!confirm(T('Möchten Sie diese Rechnungsvorlage wirklich löschen?'))) return;
      await window.rechly.deleteInvoiceTemplate(tplId);
      currentStore = await window.rechly.getStore();
      closeTemplateModal();
      showTemplateModal();
      showToast(T('Vorlage gelöscht.'));
    }

    function createInvoiceFromTemplate(tplId) {
      const templates = currentStore.invoiceTemplates || [];
      const tpl = templates.find(t => t.id === tplId);
      closeTemplateModal();
      if (!tpl) return;

      editingInvoiceId = null;
      editorDocType = 'invoice';
      const nextNum = getCalculatedNextInvoiceNumber();
      invoiceDraftPrefill = {
        client_id: tpl.client_id || '',
        invoice_number: nextNum,
        issue_date: localToday(),
        due_date: defaultInvoiceDueDate(localToday(), tpl.payment_terms),
        delivery_date: '',
        delivery_date_until: '',
        status: 'draft',
        notes: tpl.notes || '',
        payment_terms: tpl.payment_terms || currentStore.company?.payment_terms_default || '',
        skonto_percent: tpl.skonto_percent,
        skonto_days: tpl.skonto_days,
        ...(typeof tpl.intro_text === 'string' ? { intro_text: tpl.intro_text } : {}),
        ...(tpl.purchase_order_ref ? { purchase_order_ref: tpl.purchase_order_ref } : {}),
        ...(tpl.project_ref ? { project_ref: tpl.project_ref } : {}),
        ...(tpl.contract_ref ? { contract_ref: tpl.contract_ref } : {}),
        ...(tpl.buyer_reference ? { buyer_reference: tpl.buyer_reference } : {}),
        items: (tpl.items || []).map(it => ({
          description: it.description || '',
          ...(it.long_description ? { long_description: it.long_description } : {}),
          quantity: it.quantity || 1,
          unit_of_measure: it.unit_of_measure || T('Stunde'),
          price: it.price || 0,
          tax_rate_percent: it.tax_rate_percent !== undefined ? it.tax_rate_percent : (currentStore.company?.is_small_business ? 0 : 19),
          discount_percent: it.discount_percent || 0,
          ...(it.is_discount ? { is_discount: true } : {}),
          delivery_date: it.delivery_date || '',
          delivery_date_until: it.delivery_date_until || '',
        })),
      };
      showView('create-invoice');
      showToast(T('Neue Rechnung aus Vorlage „{0}“ erstellt.', [tpl.name]));
    }

    function applyInvoiceTemplate(tplId) {
      if (!tplId) return;
      const templates = currentStore.invoiceTemplates || [];
      const tpl = templates.find(t => t.id === tplId);
      if (!tpl) return;

      if (tpl.client_id) {
        const clientSelect = document.getElementById('inv-client');
        if (clientSelect) clientSelect.value = tpl.client_id;
      }
      if (tpl.payment_terms) {
        const termsInput = document.getElementById('inv-terms');
        if (termsInput) termsInput.value = tpl.payment_terms;
      }
      setSkontoFields(tpl.skonto_percent, tpl.skonto_days);
      if (typeof tpl.intro_text === 'string') {
        const introInput = document.getElementById('inv-intro');
        if (introInput) introInput.value = tpl.intro_text;
      }
      for (const [field, id] of [['purchase_order_ref','inv-po-ref'],['project_ref','inv-project-ref'],['contract_ref','inv-contract-ref'],['buyer_reference','inv-buyer-ref']]) {
        const el = document.getElementById(id);
        if (el && tpl[field]) el.value = tpl[field];
      }

      const tbody = document.getElementById('inv-items-body');
      if (tbody && Array.isArray(tpl.items) && tpl.items.length > 0) {
        tbody.innerHTML = '';
        for (const it of tpl.items) {
          addInvoiceItemRow(
            it.description || '',
            it.quantity || 1,
            it.unit_of_measure || T('Stunde'),
            it.price || 0,
            it.tax_rate_percent !== undefined ? it.tax_rate_percent : 19,
            it.delivery_date || '',
            it.delivery_date_until || '',
            Boolean(it.is_discount),
            it.long_description || ''
          );
        }
        calculateTotals();
      }
      showToast(T('Vorlage „{0}“ angewendet.', [tpl.name]));
    }

    async function saveCurrentAsTemplate() {
      const rows = document.querySelectorAll('#inv-items-body tr');
      if (!rows.length) {
        showToast(T('Bitte fügen Sie mindestens eine Position hinzu.'), 'error');
        return;
      }
      const clientId = document.getElementById('inv-client')?.value || '';
      const clientName = (currentStore.clients || []).find(c => c.id === clientId)?.name || '';
      const defaultName = clientName ? T('Vorlage für {0}', [clientName]) : T('Rechnungsvorlage {0}', [localToday()]);
      const name = prompt(T('Name für diese Rechnungsvorlage:'), defaultName);
      if (!name || !name.trim()) return;

      const items = [];
      rows.forEach(tr => {
        const desc = tr.querySelector('.item-desc')?.value.trim();
        const longDesc = (tr.querySelector('.item-long-desc')?.value || '').replace(/\r\n?/g, '\n').trim();
        const qty = parseDecimalInput(tr.querySelector('.item-qty')?.value) || 1;
        const unit = tr.querySelector('.item-unit')?.value.trim() || T('Stück');
        const price = Number(readRowNetPrice(tr)) || 0;
        const vat = parseDecimalInput(tr.querySelector('.item-vat')?.value) || 0;
        const dDate = tr.querySelector('.item-delivery-date')?.value?.trim();
        const dUntil = tr.querySelector('.item-delivery-until')?.value?.trim();
        if (desc) {
          const item = {
            description: desc,
            quantity: qty,
            unit_of_measure: unit,
            price,
            tax_rate_percent: vat,
          };
          if (longDesc) item.long_description = longDesc;
          if (tr.dataset.discount === '1') item.is_discount = true;
          if (dDate) item.delivery_date = dDate;
          if (dUntil) item.delivery_date_until = dUntil;
          items.push(item);
        }
      });

      const skonto = checkSkontoFields();
      if (skonto.problem) {
        document.getElementById(skonto.fieldId)?.focus();
        showToast(T(RechlySkonto.SKONTO_PROBLEM_MESSAGES[skonto.problem]), 'error');
        return;
      }
      const introInputEl = document.getElementById('inv-intro');
      const poRefTpl = document.getElementById('inv-po-ref')?.value.trim() || '';
      const projRefTpl = document.getElementById('inv-project-ref')?.value.trim() || '';
      const contractRefTpl = document.getElementById('inv-contract-ref')?.value.trim() || '';
      const buyerRefTpl = document.getElementById('inv-buyer-ref')?.value.trim() || '';
      const template = {
        id: `tpl-${Date.now()}`,
        name: name.trim(),
        client_id: clientId || null,
        items,
        payment_terms: document.getElementById('inv-terms')?.value || '',
        ...(skonto.terms ? { skonto_percent: skonto.terms.percent, skonto_days: skonto.terms.days } : {}),
        ...(introInputEl ? { intro_text: introInputEl.value.replace(/\r\n?/g, '\n').trim() } : {}),
        ...(poRefTpl ? { purchase_order_ref: poRefTpl } : {}),
        ...(projRefTpl ? { project_ref: projRefTpl } : {}),
        ...(contractRefTpl ? { contract_ref: contractRefTpl } : {}),
        ...(buyerRefTpl ? { buyer_reference: buyerRefTpl } : {}),
        created_at: Date.now(),
      };

      await window.rechly.saveInvoiceTemplate(template);
      currentStore = await window.rechly.getStore();
      showToast(T('Vorlage „{0}“ erfolgreich gespeichert!', [template.name]));

      const picker = document.getElementById('inv-template-picker');
      if (picker) {
        const templates = currentStore.invoiceTemplates || [];
        picker.innerHTML = `<option value="">${T('Vorlage laden…')}</option>` +
          templates.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
      }
    }

    // ─── List pages: search, sortable columns, sums and click to open (ui/listTools.js) ───
    const LIST_SORT_KEY = 'rechly.list.sort';
    const listState = {
      invoices: { term: '', sort: { key: 'created', dir: 'desc' } },
      offers: { term: '', sort: null },
      clients: { term: '', sort: null },
      products: { term: '', sort: null },
      expenses: { term: '', sort: null },
    };
    try {
      const saved = JSON.parse(window.localStorage?.getItem(LIST_SORT_KEY) || '{}');
      for (const view of Object.keys(listState)) {
        const s = saved?.[view];
        if (s && typeof s.key === 'string' && /^[a-z]+$/.test(s.key) && (s.dir === 'asc' || s.dir === 'desc')) listState[view].sort = { key: s.key, dir: s.dir };
      }
    } catch { /* first start or blocked storage: default order */ }

    function listSearchHtml(view, placeholder) {
      return `<label class="list-search">${icon('search')}<input type="search" id="list-search" value="${esc(listState[view].term)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off" spellcheck="false" oninput="setListSearch('${view}', this.value)"></label>`;
    }
    /** Column heading that sorts the list; the arrow shows the current direction. */
    function sortTh(view, key, label, cls = '', firstDir = 'asc') {
      const sort = listState[view].sort;
      const dir = sort && sort.key === key ? sort.dir : '';
      return `<th class="sortable ${cls}" aria-sort="${dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}"><button type="button" class="th-sort${dir ? ' is-sorted' : ''}" data-sort-key="${key}" title="${T('Nach dieser Spalte sortieren')}" onclick="setListSort('${view}', '${key}', '${firstDir}')"><span>${label}</span>${icon(dir === 'desc' ? 'sortDown' : 'sortUp')}</button></th>`;
    }
    function applyListSort(view, rows, accessors) {
      const sort = listState[view].sort;
      const accessor = sort && accessors[sort.key];
      return accessor ? RechlyList.sortRows(rows, accessor, sort.dir) : rows;
    }
    const LIST_RESULTS = {
      invoices: () => invoiceResultsHtml(),
      offers: () => offerResultsHtml(),
      clients: () => clientResultsHtml(),
      products: () => productResultsHtml(),
      expenses: () => expenseResultsHtml(),
    };
    function refreshListResults(view, focusSortKey) {
      const box = document.getElementById('list-results');
      if (!box || currentView !== view) return;
      box.innerHTML = LIST_RESULTS[view]();
      if (view === 'products') updateProductBulkBar();
      if (focusSortKey) box.querySelector?.(`[data-sort-key="${focusSortKey}"]`)?.focus();
    }
    /** Typing in a list's search field redraws only the rows, so the field keeps the cursor. */
    function setListSearch(view, term) {
      listState[view].term = String(term || '');
      refreshListResults(view);
    }
    function setListSort(view, key, firstDir) {
      listState[view].sort = RechlyList.nextSort(listState[view].sort, key, firstDir);
      try {
        const saved = {};
        for (const [name, state] of Object.entries(listState)) if (state.sort) saved[name] = state.sort;
        window.localStorage?.setItem(LIST_SORT_KEY, JSON.stringify(saved));
      } catch { /* the order still applies until the app closes */ }
      refreshListResults(view, key);
    }
    function clearListSearch(view) {
      listState[view].term = '';
      if (view === 'invoices') invoiceFilter = 'all';
      showView(view);
    }
    /** "Nothing here yet" and "nothing matches" for a list, with the one useful next step. */
    function listEmptyHtml({ view, colspan, total, iconName, title, text, action, actionLabel }) {
      const filtered = total > 0;
      return `<tr><td colspan="${colspan}"><div class="empty-state"><div class="empty-state-icon">${icon(filtered ? 'search' : iconName)}</div><h3>${filtered ? T('Keine Treffer') : title}</h3><p>${filtered ? T('Ändern Sie den Suchbegriff oder setzen Sie die Filter zurück.') : text}</p><button class="btn ${filtered ? 'btn-secondary' : 'btn-primary'}" onclick="${filtered ? `clearListSearch('${view}')` : action}">${filtered ? T('Filter zurücksetzen') : actionLabel}</button></div></td></tr>`;
    }
    /** A click anywhere on a row opens it; buttons, menus, selects and marked text keep their own behaviour. */
    const ROW_OPENERS = {
      invoice: id => editInvoice(id),
      offer: id => editOffer(id),
      client: id => editClient(id),
      product: id => editProduct(id),
      expense: id => editExpense(id),
    };
    function handleRowClick(event) {
      const row = event.target?.closest?.('tr[data-open]');
      if (!row || event.target.closest('button, a, input, select, textarea, label, .row-menu')) return;
      if (String(window.getSelection?.() || '').trim()) return;
      const [kind, ...rest] = row.dataset.open.split(':');
      ROW_OPENERS[kind]?.(rest.join(':'));
    }
    function createInvoiceForClient(clientId) {
      createNewInvoice();
      const select = document.getElementById('inv-client');
      if (!select || !clientId) return;
      select.value = clientId;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // ─── View 1: Invoices List ───
    let invoiceFilter = 'all';
    const invoiceMatchesFilter = (i, filter) => filter === 'all' || (filter === 'overdue' ? isOverdue(i) : normalizeInvoiceStatus(i.status) === filter);
    function filteredInvoices() {
      const clients = currentStore.clients || [];
      const clientName = id => clients.find(c => c.id === id)?.name || '';
      const rows = (currentStore.invoices || []).filter(i => invoiceMatchesFilter(i, invoiceFilter)
        && RechlyList.matches([i.invoice_number, clientName(i.client_id), money(signedGross(i)), i.total_gross, i.preceding_invoice_number, ...(i.items || []).map(it => it.description)], listState.invoices.term));
      return applyListSort('invoices', rows, {
        created: i => i.created_at || 0,
        number: i => i.invoice_number || '',
        date: i => i.issue_date || '',
        due: i => i.due_date || '',
        amount: i => signedGross(i),
        status: i => normalizeInvoiceStatus(i.status),
      });
    }
    function invoiceResultsHtml() {
      const all = currentStore.invoices || [];
      const clients = currentStore.clients || [];
      const invoices = filteredInvoices();
      const term = listState.invoices.term.trim();
      const total = invoices.reduce((n, i) => n + signedGross(i), 0);
      return `<p class="result-count" role="status">${T('{0} von {1} Rechnungen', [invoices.length, all.length])}${term ? (' ' + T('· Suche: „{0}“', [esc(term)]) + '') : ''}${invoices.length > 1 ? ` <span class="result-sum">${T('Summe {0}', [money(total)])}</span>` : ''}</p>
        <div class="table-scroll"><table><thead><tr>${sortTh('invoices', 'number', T('Rechnung / Kunde'))}${sortTh('invoices', 'date', T('Datum'), 'col-issue', 'desc')}${sortTh('invoices', 'due', T('Fällig'))}${sortTh('invoices', 'amount', T('Betrag'), 'numeric', 'desc')}${sortTh('invoices', 'status', T('Status'))}<th>${T('Aktionen')}</th></tr></thead><tbody>
        ${invoices.map(i=>`<tr class="row-link" data-open="invoice:${esc(i.id)}"><td><button class="text-button" onclick="editInvoice('${i.id}')">${esc(i.invoice_number || T('Ohne Nummer'))}</button>${i.document_type === 'credit_note' ? (' <span class="badge" style="background:#fef3c7;color:#92400e;font-size:10px;padding:1px 6px;border-radius:4px;">' + T('Gutschrift') + '</span>') : ''}<span class="cell-sub">${esc(clients.find(c=>c.id===i.client_id)?.name || T('Unbekannter Kunde'))}${i.preceding_invoice_number ? (' ' + T('· zu {0}', [esc(i.preceding_invoice_number)]) + '') : ''}</span></td><td class="col-issue">${dateLabel(i.issue_date)}</td><td class="${isOverdue(i)?'overdue-text':''}">${dateLabel(i.due_date)}${isOverdue(i)?('<span class="cell-sub">' + T('Überfällig') + '</span>'):''}</td><td class="numeric">${money(signedGross(i))}${invoiceTotalPrepaid(i) > 0 ? `<span class="cell-sub">${T('Offen: {0}', [money(invoiceDuePayable(i))])}</span>` : ''}</td><td>${invoiceStatusSelect(i)}${paidAtLine(i)}${dunningStatusLine(i)}${skontoStatusLine(i)}</td><td><div class="row-actions">${invoiceRowActions(i)}</div></td></tr>`).join('') || `<tr><td colspan="6"><div class="empty-state"><div class="empty-state-icon">${icon(all.length ? 'search' : 'receipt')}</div><h3>${all.length?T('Keine passenden Rechnungen'):T('Ihre erste Rechnung beginnt hier')}</h3><p>${all.length?T('Ändern Sie den Suchbegriff oder setzen Sie die Filter zurück.'):T('Erfassen Sie Ihre Leistungen und behalten Sie Zahlungen im Blick.')}</p><button class="btn ${all.length ? 'btn-secondary' : 'btn-primary'}" onclick="${all.length?"openInvoiceFilter('all')":"createNewInvoice()"}">${all.length?T('Filter zurücksetzen'):T('Rechnung erstellen')}</button></div></td></tr>`}
        </tbody></table></div>`;
    }
    function renderInvoicesView(container) {
      const all = currentStore.invoices || [];
      const count = filter => all.filter(i => invoiceMatchesFilter(i, filter)).length;
      container.innerHTML = `<div class="page-header"><div><div class="eyebrow">${T('DOKUMENTE')}</div><h1 class="page-title">${T('Rechnungen')}</h1><p class="page-subtitle">${T('Zahlungen verfolgen, Rechnungen bearbeiten und Dokumente exportieren.')}</p></div><div style="display:flex; gap:8px;"><button class="btn btn-secondary" onclick="showTemplateModal()">${icon('file') + T('Aus Vorlage…')}</button><button class="btn btn-primary" onclick="createNewInvoice()">${T('+ Neue Rechnung')}</button></div></div>
        <div class="card"><div class="invoice-toolbar"><div class="filter-tabs" role="group" aria-label="${T('Rechnungsstatus')}">
        ${[['all',T('Alle')],['draft',T('Entwürfe')],['sent',T('Offen')],['overdue',T('Überfällig')],['paid',T('Bezahlt')]].map(([v,l])=>`<button class="filter-tab ${invoiceFilter===v?'selected':''}" aria-pressed="${invoiceFilter===v}" onclick="invoiceFilter='${v}'; renderInvoicesView(document.getElementById('content-container'))">${l}<span class="tab-count">${count(v)}</span></button>`).join('')}</div>
        ${listSearchHtml('invoices', T('Nummer, Kunde, Betrag oder Leistung suchen …'))}</div>
        <div id="list-results">${invoiceResultsHtml()}</div></div>`;
    }

    // ─── View 2: Create & Edit Invoice with Text-to-Invoice ───
    function editInvoice(id) {
      const inv = (currentStore.invoices || []).find(i => i.id === id);
      if (isInvoiceLocked(inv)) {
        // Issued invoices open read-only, with the way to correct them.
        previewInvoice(id);
        return;
      }
      editingInvoiceId = id;
      showView('create-invoice');
    }

    function renderCreateInvoiceView(container, docType = 'invoice') {
      editorDocType = docType;
      const isOffer = docType === 'offer';
      const editingId = isOffer ? editingOfferId : editingInvoiceId;
      const isEditing = Boolean(editingId);
      const inv = isEditing ? ((isOffer ? currentStore.offers : currentStore.invoices) || []).find(d => d.id === editingId) : null;
      const prefill = !isEditing && !isOffer ? invoiceDraftPrefill : null;
      // Existing documents and copies keep their price entry; new ones use the last choice.
      editorPriceMode = currentStore.company?.is_small_business
        ? 'net'
        : inv
          ? RechlyPrice.normalizePriceMode(inv.price_mode)
          : (prefill && prefill.price_mode !== undefined ? RechlyPrice.normalizePriceMode(prefill.price_mode) : preferredPriceMode());
      editorReverseCharge = !isOffer && !currentStore.company?.is_small_business
        && Boolean(inv ? inv.reverse_charge : prefill?.reverse_charge);
      if (editorReverseCharge) editorPriceMode = 'net';
      editorZeroVat = isOffer ? null : ((inv ? inv.e_invoice?.zero_vat : prefill?.zero_vat) || null);
      const docLabel = isOffer ? T('Angebot') : T('Rechnung');
      const backView = isOffer ? 'offers' : 'invoices';
      const year = new Date().getFullYear();
      const prefix = `${isOffer ? 'AN' : 'RE'}-${year}-`;
      const numbers = ((isOffer ? currentStore.offers : currentStore.invoices) || []).map(d => isOffer ? d.offer_number : d.invoice_number).filter(n => n?.startsWith(prefix)).map(n => Number(n.slice(prefix.length))).filter(Number.isSafeInteger);
      const defaultOfferNumber = `AN-${year}-` + String(Math.max(0, ...numbers) + 1).padStart(3, '0');
      const calculatedInvoiceNumber = getCalculatedNextInvoiceNumber();
      const defaultNumber = isOffer ? defaultOfferNumber : (prefill?.invoice_number || calculatedInvoiceNumber);
      const docNumber = inv ? (isOffer ? inv.offer_number : inv.invoice_number) : (prefill?.invoice_number || defaultNumber);
      const selectedClientId = inv ? inv.client_id : (prefill?.client_id || '');
      const issueDateValue = inv ? (inv.issue_date || '') : (prefill?.issue_date || localToday());
      const deliveryDateValue = inv ? (inv.delivery_date || '') : (prefill?.delivery_date || '');
      const deliveryUntilValue = inv ? (inv.delivery_date_until || '') : (prefill?.delivery_date_until || '');
      const termsValue = inv ? (inv.payment_terms || '') : (prefill?.payment_terms || (currentStore.company.payment_terms_default || 'Zahlbar innerhalb von 14 Tagen ohne Abzug.'));
      const skontoPercentValue = String((inv || prefill)?.skonto_percent ?? '').replace('.', ',');
      const skontoDaysValue = (inv || prefill)?.skonto_days ?? '';
      // New invoices: due date from the payment term (Einstellungen → Rechnungsdesign), and it follows the
      // invoice date until the user picks one. Offers stay valid for 30 days.
      const dueIsAuto = !inv && !isOffer && !prefill?.due_date_manual;
      const dueValue = inv ? (isOffer ? inv.valid_until : inv.due_date) : (prefill?.due_date || (isOffer ? RechlyDocStyle.addIsoDays(issueDateValue, 30) : defaultInvoiceDueDate(issueDateValue, termsValue)));
      const introValue = inv
        ? resolveDocumentIntroText(docType, inv.intro_text, currentStore.company)
        : (prefill && typeof prefill.intro_text === 'string'
            ? prefill.intro_text
            : resolveDocumentIntroText(docType, undefined, currentStore.company));
      // New invoices start as drafts (like on the web): they stay editable until marked as sent.
      const statusValue = inv ? inv.status : (prefill?.status || 'draft');
      const invDocType = !isOffer ? ((inv?.document_type || prefill?.document_type) === 'credit_note' ? 'credit_note' : 'invoice') : 'offer';
      const precedingNumValue = inv ? (inv.preceding_invoice_number || '') : (prefill?.preceding_invoice_number || '');
      const precedingDateValue = inv ? (inv.preceding_invoice_date || '') : (prefill?.preceding_invoice_date || '');
      const initialPrepayments = (!isOffer && Array.isArray(inv?.prepayments)) ? inv.prepayments : (!isOffer && Array.isArray(prefill?.prepayments) ? prefill.prepayments : []);
      const poRefValue = inv ? (inv.purchase_order_ref || '') : (prefill?.purchase_order_ref || '');
      const projectRefValue = inv ? (inv.project_ref || '') : (prefill?.project_ref || '');
      const contractRefValue = inv ? (inv.contract_ref || '') : (prefill?.contract_ref || '');
      const buyerRefValue = inv ? (inv.buyer_reference || '') : (prefill?.buyer_reference || '');
      const deliveryNoteValue = isOffer ? '' : (inv ? (inv.delivery_note_ref || '') : (prefill?.delivery_note_ref || ''));
      const hasAnyRef = Boolean(poRefValue || projectRefValue || contractRefValue || buyerRefValue || deliveryNoteValue);
      const selectedClientObj = (currentStore.clients || []).find(c => c.id === selectedClientId) || null;
      const invEInvoice = (!isOffer && inv?.e_invoice) ? inv.e_invoice : {};
      const buyerGlnObj = invEInvoice.buyer_identifier || selectedClientObj?.buyer_identifier || null;
      const deliveryObj = invEInvoice.delivery || null;
      const hasAnyEInvoice = Boolean(buyerGlnObj?.value || deliveryObj?.name);
      const clientDeliveryOptions = (selectedClientObj?.delivery_locations || [])
        .map((loc, idx) => `<option value="${idx}">${esc(loc.name)} – ${esc(loc.city)}${loc.identifier?.value ? ` (GLN: ${esc(loc.identifier.value)})` : ''}</option>`)
        .join('');

      const titleText = isEditing && inv ? `${docLabel} ${docNumber || ''} bearbeiten` : `${isOffer ? T('Neues Angebot') : T('Neue Rechnung')} erstellen`;
      const submitText = isEditing ? icon('save') + T('Änderungen speichern') : `${docLabel} speichern`;
      const subtitleText = isOffer
        ? (isEditing ? T('Passen Sie Positionen, Gültigkeit und Konditionen des Angebots an.') : T('Kostenvoranschlag erstellen und nach Annahme mit einem Klick in eine Rechnung umwandeln.'))
        : (isEditing ? T('Passen Sie Positionen, Rechnungsdaten und Konditionen der bestehenden Rechnung an.') : T('Mit automatischer Berechnung und E-Rechnung-Unterstützung.'));
      const products = currentStore.products || [];
      const productOptions = products.map(pr => `<option value="${esc(pr.id)}">${esc(pr.name)} – ${money(pr.price)} / ${esc(pr.unit_of_measure || T('Stück'))}</option>`).join('');

      const clients = currentStore.clients || [];
      const clientOptions = clients.map(c => `<option value="${c.id}" ${selectedClientId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
      const aiSettings = currentStore.aiSettings || {};
      const activeProvider = aiSettings.active_provider || 'ollama';
      const aiLabel = activeProvider === 'openai'
        ? T('OpenAI ({0})', [aiSettings.openai_model || 'gpt-4o-mini'])
        : activeProvider === 'anthropic'
        ? T('Claude ({0})', [aiSettings.anthropic_model?.includes('haiku') ? T('Haiku') : T('Sonnet')])
        : T('{0} (lokal)', [aiSettings.ollama_model || RECHLY_MODEL_FAMILY[aiSettings.selected_tier]?.modelIdentifier || RECHLY_MODEL_FAMILY[DEFAULT_TIER].modelIdentifier]);

      let initialItemRows = '';
      const itemsSource = (inv && Array.isArray(inv.items) && inv.items.length > 0)
        ? inv.items
        : (prefill && Array.isArray(prefill.items) && prefill.items.length > 0)
          ? prefill.items
          : null;

      if (itemsSource) {
        initialItemRows = itemsSource.map(it => buildInvoiceItemRowHtml({
          description: it.description || '',
          long_description: it.long_description || '',
          quantity: it.quantity ?? 1,
          unit_of_measure: it.unit_of_measure || T('Stunde'),
          price: it.price ?? 0,
          tax_rate_percent: it.tax_rate_percent !== undefined ? it.tax_rate_percent : (currentStore.company.is_small_business ? 0 : 19),
          is_discount: Boolean(it.is_discount),
          delivery_date: it.delivery_date || '',
          delivery_date_until: it.delivery_date_until || '',
        })).join('');
      } else {
        initialItemRows = buildInvoiceItemRowHtml({
          description: T('Beratung und Konzeption'),
          quantity: 1,
          unit_of_measure: T('Stunde'),
          price: 110,
          tax_rate_percent: currentStore.company.is_small_business ? 0 : 19,
          delivery_date: '',
          delivery_date_until: '',
        }, true);
      }

      const templatesList = currentStore.invoiceTemplates || [];
      const templatePickerOptions = templatesList.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');

      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${titleText}</div>
            <div class="page-subtitle">${subtitleText}</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            ${isEditing && !isOffer && inv ? `
              <button class="btn btn-secondary" onclick="previewInvoice('${inv.id}')">${icon('printer') + T('PDF Vorschau')}</button>
              ${window.RechlyRowMenu.html([
                { label: 'ZUGFeRD (PDF)', icon: 'paperclip', action: `exportZugferd('${inv.id}')` },
                { label: T('XRechnung (XML)'), icon: 'code', action: `exportXRechnung('${inv.id}')` },
                { label: T('Duplizieren'), icon: 'copy', action: `duplicateInvoice('${inv.id}')` },
              ], T('Weitere Aktionen für {0}', [docNumber || T('Ohne Nummer')]), { buttonClass: 'btn btn-secondary btn-icon page-menu-btn' })}
            ` : ''}
            <button class="btn btn-secondary" onclick="showView('${backView}')">${T('Zurück zur Übersicht')}</button>
          </div>
        </div>

        <!-- AI Text-to-Invoice Bar -->
        <div class="ai-bar">
          <label class="ai-bar-label" for="ai-quick-text">${icon('sparkles')}${T('KI-Schnellerfassung')}</label>
          <input type="text" id="ai-quick-text" placeholder="${T('z. B. Rechnung an Müller GmbH: 10 Std. Beratung à 120€ und Hosting 250€, zahlbar in 14 Tagen mit 2% Skonto')}">
          <button class="btn btn-primary" id="ai-quick-btn" onclick="executeAiQuickFill()">${T('Ausfüllen')}</button>
          <button type="button" class="btn btn-secondary btn-icon ai-bar-settings" onclick="openSettingsTab('ai')" title="${esc(T('KI-Modell wechseln (aktuell: {0})', [aiLabel]))}" aria-label="${esc(T('KI-Modell wechseln (aktuell: {0})', [aiLabel]))}">${icon('sliders')}</button>
        </div>

        <div class="card">
          <div class="form-grid">
            <div class="form-group">
              <label>${T('Kunde auswählen')} <button class="btn btn-secondary btn-sm" style="padding:1px 6px; font-size:11px;" onclick="showNewClientModal()">${T('+ Neu')}</button></label>
              <select id="inv-client" onchange="onInvoiceClientSelectionChange()">${clientOptions || ('<option value="">' + T('Keine Kunden angelegt') + '</option>')}</select>
            </div>
            <div class="form-group">
              <label>${isOffer ? T('Angebotsnummer') : T('Rechnungsnummer')}</label>
              <input type="text" id="inv-num" value="${esc(inv ? (docNumber || '') : defaultNumber)}">
            </div>
            <div class="form-group">
              <label>${isOffer ? T('Angebotsdatum') : T('Rechnungsdatum')}</label>
              <input type="date" id="inv-date" value="${issueDateValue}" onchange="refreshAutoDueDate(); calculateTotals()">
            </div>
            <div class="form-group">
              <label>${isOffer ? T('Gültig bis') : T('Fälligkeitsdatum')}</label>
              <input type="date" id="inv-due" value="${dueValue || ''}" data-auto="${dueIsAuto ? '1' : ''}" oninput="this.dataset.auto = ''; calculateTotals()">
            </div>
            ${!isOffer ? `
            <div class="form-group">
              <label>${T('Leistungszeitraum von')}</label>
              <input type="date" id="inv-delivery-date" value="${deliveryDateValue}" title="${T('Liefer-/Leistungsdatum bzw. Beginn des Zeitraums')}">
            </div>
            <div class="form-group">
              <label>${T('Leistungszeitraum bis (optional)')}</label>
              <input type="date" id="inv-delivery-until" value="${deliveryUntilValue}" title="${T('Ende des Leistungszeitraums')}">
            </div>
            ` : ''}
            <div class="form-group">
              <label>${T('Status')}</label>
              <select id="inv-status">${isOffer ? offerStatusOptions(statusValue) : invoiceStatusOptions(statusValue, inv ? inv.status : undefined)}</select>
            </div>
            ${!isOffer ? `
            <div class="form-group">
              <label for="inv-doc-type">${T('Dokumenttyp')}</label>
              <select id="inv-doc-type" onchange="onInvoiceDocumentTypeChange()">
                <option value="invoice" ${invDocType !== 'credit_note' ? 'selected' : ''}>${T('Rechnung (Typ 380)')}</option>
                <option value="credit_note" ${invDocType === 'credit_note' ? 'selected' : ''}>${T('Gutschrift / Storno (Typ 381)')}</option>
              </select>
            </div>
            <div class="form-group" id="inv-preceding-num-group" style="display:${invDocType === 'credit_note' ? 'flex' : 'none'}; flex-direction:column;">
              <label for="inv-preceding-num">${T('Bezugsrechnung (BT-25, optional)')}</label>
              <input type="text" id="inv-preceding-num" maxlength="200" value="${esc(precedingNumValue)}" placeholder="z. B. RE-2026-001">
            </div>
            <div class="form-group" id="inv-preceding-date-group" style="display:${invDocType === 'credit_note' ? 'flex' : 'none'}; flex-direction:column;">
              <label for="inv-preceding-date">${T('Datum Bezugsrechnung (BT-26)')}</label>
              <input type="date" id="inv-preceding-date" value="${esc(precedingDateValue)}">
            </div>` : ''}
          </div>

          <details id="inv-references-section" ${hasAnyRef ? 'open' : ''} style="margin-top:16px; border:1px solid #e2e8f0; border-radius:8px; padding:10px 14px; background:#f8fafc;">
            <summary style="cursor:pointer; font-weight:600; font-size:13px; color:#334155;">${isOffer ? T('Referenzen (optional) – Bestellnummer, Projekt, Vertrag, Aktenzeichen') : T('Referenzen (optional) – Bestellnummer, Lieferschein, Projekt, Vertrag, Aktenzeichen')}</summary>
            <div class="form-grid" style="margin-top:12px;">
              <div class="form-group">
                <label for="inv-po-ref">${T('Bestellnummer / Bestellreferenz (BT-13)')}</label>
                <input type="text" id="inv-po-ref" maxlength="200" value="${esc(poRefValue)}" placeholder="z. B. PO-2026-1042">
              </div>${!isOffer ? `
              <div class="form-group">
                <label for="inv-delivery-note-ref">${T('Lieferscheinnummer (optional, BT-16)')}</label>
                <input type="text" id="inv-delivery-note-ref" maxlength="200" value="${esc(deliveryNoteValue)}" placeholder="z. B. LS-2026-0815">
              </div>` : ''}
              <div class="form-group">
                <label for="inv-project-ref">${T('Projekt / Bauvorhaben (BT-11)')}</label>
                <input type="text" id="inv-project-ref" maxlength="200" value="${esc(projectRefValue)}" placeholder="${T('z. B. BV Hauptstraße 12')}">
              </div>
              <div class="form-group">
                <label for="inv-contract-ref">${T('Vertragsnummer (BT-12)')}</label>
                <input type="text" id="inv-contract-ref" maxlength="200" value="${esc(contractRefValue)}" placeholder="z. B. V-2026-88">
              </div>
              <div class="form-group">
                <label for="inv-buyer-ref">${T('Aktenzeichen / Käuferreferenz (BT-10)')}</label>
                <input type="text" id="inv-buyer-ref" maxlength="200" value="${esc(buyerRefValue)}" placeholder="z. B. AZ 4711/26">
                <small style="font-size:11px; color:#64748b;">${T('Wird als Käuferreferenz (BT-10) exportiert, sofern beim Kunden keine Leitweg-ID hinterlegt ist.')}</small>
              </div>
            </div>
          </details>
          ${!isOffer ? `
          <details id="inv-einvoice-section" ${hasAnyEInvoice ? 'open' : ''} style="margin-top:10px; border:1px solid #e2e8f0; border-radius:8px; padding:10px 14px; background:#f8fafc;">
            <summary style="cursor:pointer; font-weight:600; font-size:13px; color:#334155;">${T('E-Rechnung (optional) – Käufer-GLN & Lieferort')}</summary>
            <div class="form-grid" style="margin-top:12px;">
              <div class="form-group">
                <label for="inv-buyer-gln-value">${T('Käufer-GLN / Käuferkennung')}</label>
                <input type="text" id="inv-buyer-gln-value" maxlength="200" value="${esc(buyerGlnObj?.value || '')}" placeholder="z. B. 4012345000009">
              </div>
              <div class="form-group">
                <label for="inv-buyer-gln-scheme">${T('Schema Käuferkennung')}</label>
                <select id="inv-buyer-gln-scheme">
                  <option value="0088" ${!buyerGlnObj?.value || buyerGlnObj?.scheme === '0088' ? 'selected' : ''}>${T('GLN (13 Ziffern)')}</option>
                  <option value="" ${buyerGlnObj?.value && !buyerGlnObj?.scheme ? 'selected' : ''}>${T('Ohne Schema (interne Kennung)')}</option>
                </select>
              </div>
              <div class="form-group" style="grid-column: span 2;">
                <label for="inv-delivery-preset">${T('Gespeicherte Lieferfiliale des Kunden übernehmen')}</label>
                <select id="inv-delivery-preset" onchange="applyClientDeliveryPreset(this.value)">
                  <option value="">${T('— Keine Lieferfiliale vorausgewählt —')}</option>
                  ${clientDeliveryOptions}
                </select>
              </div>
              <div class="form-group">
                <label for="inv-deliv-name">${T('Lieferort Name / Filiale')}</label>
                <input type="text" id="inv-deliv-name" maxlength="200" value="${esc(deliveryObj?.name || '')}" placeholder="${T('z. B. Lager Nord')}">
              </div>
              <div class="form-group">
                <label for="inv-deliv-street">${T('Lieferort Straße & Nr.')}</label>
                <input type="text" id="inv-deliv-street" maxlength="200" value="${esc(deliveryObj?.street || '')}" placeholder="${T('Werkstraße 5')}">
              </div>
              <div class="form-group">
                <label for="inv-deliv-plz">${T('Lieferort PLZ')}</label>
                <input type="text" id="inv-deliv-plz" maxlength="20" value="${esc(deliveryObj?.postal_code || '')}" placeholder="20095">
              </div>
              <div class="form-group">
                <label for="inv-deliv-city">${T('Lieferort Ort')}</label>
                <input type="text" id="inv-deliv-city" maxlength="200" value="${esc(deliveryObj?.city || '')}" placeholder="${T('Hamburg')}">
              </div>
              <div class="form-group">
                <label for="inv-deliv-country">${T('Lieferort Land (ISO-2)')}</label>
                <input type="text" id="inv-deliv-country" maxlength="2" value="${esc(deliveryObj?.country || 'DE')}" placeholder="DE">
              </div>
              <div class="form-group">
                <label for="inv-deliv-gln-value">${T('Lieferort-GLN (optional)')}</label>
                <input type="text" id="inv-deliv-gln-value" maxlength="200" value="${esc(deliveryObj?.identifier?.value || '')}" placeholder="z. B. 4012345000016">
              </div>
              <div class="form-group">
                <label for="inv-deliv-gln-scheme">${T('Schema Lieferort-Kennung')}</label>
                <select id="inv-deliv-gln-scheme">
                  <option value="0088" ${!deliveryObj?.identifier?.value || deliveryObj?.identifier?.scheme === '0088' ? 'selected' : ''}>${T('GLN (13 Ziffern)')}</option>
                  <option value="" ${deliveryObj?.identifier?.value && !deliveryObj?.identifier?.scheme ? 'selected' : ''}>${T('Ohne Schema')}</option>
                </select>
              </div>
            </div>
          </details>` : ''}

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin: 20px 0 10px 0;">
            <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
              <div style="font-weight:700; font-size:14px;">${isOffer ? T('Angebotspositionen') : T('Rechnungspositionen')}</div>
              ${priceModeToggleHtml()}
              ${!isOffer && !currentStore.company?.is_small_business ? `<label class="reverse-charge-toggle" title="${esc(T('Steuerschuldnerschaft des Leistungsempfängers, z. B. Bauleistungen an Bauunternehmer oder Leistungen an Unternehmen in der EU'))}">
                <input type="checkbox" id="inv-reverse-charge" ${editorReverseCharge ? 'checked' : ''} onchange="setEditorReverseCharge(this.checked)">
                <span>${T('§ 13b UStG (Reverse Charge)')}</span>
              </label>` : ''}
            </div>
            ${!isOffer ? `
            <div style="display:flex; gap:8px; align-items:center;">
              <select id="inv-template-picker" onchange="applyInvoiceTemplate(this.value); this.value='';" style="padding:4px 8px; font-size:12px; border:1px solid #cbd5e1; border-radius:6px; background:#fff;">
                <option value="">${T('Vorlage laden…')}</option>
                ${templatePickerOptions}
              </select>
              <button type="button" class="btn btn-secondary btn-sm" onclick="saveCurrentAsTemplate()">${icon('save') + T('Als Vorlage speichern')}</button>
            </div>` : ''}
          </div>
          <table id="inv-items-table">
            <colgroup><col class="c-select"><col class="c-desc"><col class="c-qty"><col class="c-unit"><col class="c-price"><col class="c-vat"><col class="c-actions"></colgroup>
            <thead>
              <tr>
                <th style="text-align:center;"><input type="checkbox" id="inv-items-select-all" aria-label="${T('Alle Positionen auswählen')}" onchange="toggleAllInvoiceItems(this.checked)"></th>
                <th>${T('Beschreibung')}</th>
                <th class="numeric">${T('Menge')}</th>
                <th>${T('Einheit')}</th>
                <th class="numeric" id="inv-price-header">${editorPriceMode === 'gross' ? T('Einzelpreis brutto (€)') : T('Einzelpreis (€)')}</th>
                <th class="numeric">${T('MwSt %')}</th>
                <th><span class="sr-only">${T('Aktion')}</span></th>
              </tr>
            </thead>
            <tbody id="inv-items-body">
              ${initialItemRows}
            </tbody>
          </table>
          <p id="reverse-charge-hint" class="price-mode-hint"${editorReverseCharge ? '' : ' hidden'}>${T('Steuerschuldnerschaft des Leistungsempfängers: Alle Positionen werden mit 0 % MwSt. berechnet, Preise sind Nettopreise. Die Rechnung enthält den Pflichthinweis nach § 13b UStG. Für die E-Rechnung (XRechnung/ZUGFeRD) braucht der Kunde eine USt-IdNr.')}</p>
          <p id="price-mode-hint" class="price-mode-hint"${editorPriceMode === 'gross' ? '' : ' hidden'}>${T('Sie geben Endpreise inklusive MwSt. ein. Netto und MwSt. werden daraus berechnet; die E-Rechnung (XRechnung/ZUGFeRD) enthält weiterhin Nettobeträge.')}</p>
          ${isOffer || currentStore.company?.is_small_business ? '' : zeroVatBlockHtml()}
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:10px;">
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" onclick="addInvoiceItemRow()">${T('+ Freie Position')}</button>
              <button type="button" class="btn btn-secondary btn-sm" id="add-discount-row-btn" onclick="addDiscountItemRow()">${T('+ Rabattposition')}</button>
              ${products.length > 0 ? `
              <select id="inv-product-picker" class="product-picker" onchange="addProductItem(this.value); this.value = '';">
                <option value="">${T('Aus Leistungen & Artikeln hinzufügen…')}</option>
                ${productOptions}
              </select>` : `
              <span style="font-size:12px; color:#64748b;">${T('Noch keine Leistungen angelegt.')} <a href="#" onclick="showView('products'); return false;">${T('Leistungen & Artikel anlegen ↗')}</a></span>`}
            </div>
            <div id="inv-items-bulk-bar" style="display:none; align-items:center; gap:8px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:4px 10px;">
              <span id="inv-items-selected-count" style="font-size:12px; font-weight:600; color:#334155;"></span>
              <button type="button" class="btn btn-secondary btn-sm" onclick="duplicateSelectedInvoiceItems()">${icon('copy') + T('Duplizieren')}</button>
              <button type="button" class="btn btn-danger-outline btn-sm" onclick="deleteSelectedInvoiceItems()">${T('Löschen')}</button>
            </div>
          </div>

          <div class="form-group" style="margin-top:20px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">
              <label for="inv-intro" style="margin:0;">${T('Einleitungstext (optional, DIN 5008 Klassisch)')}</label>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-secondary btn-sm" onclick="setDocumentIntroField('')">${T('Kein Text')}</button>
                <button type="button" class="btn btn-secondary btn-sm" onclick="setDocumentIntroField(resolveDocumentIntroText(editorDocType, undefined, currentStore.company))">${T('Standard')}</button>
              </div>
            </div>
            <textarea id="inv-intro" rows="2" maxlength="1000" placeholder="${T('Leer lassen, um keinen Einleitungstext anzuzeigen')}">${esc(introValue)}</textarea>
          </div>

          <div class="form-group" style="margin-top:16px;">
            <label>${T('Zahlungsbedingungen')}</label>
            <textarea id="inv-terms" rows="2" oninput="refreshAutoDueDate(); calculateTotals()">${esc(termsValue)}</textarea>
          </div>

          ${!isOffer ? `
          <fieldset class="skonto-fields" id="inv-skonto-section"${invDocType === 'credit_note' ? ' hidden' : ''}>
            <legend>${T('Skonto (optional)')}</legend>
            <div class="skonto-inputs">
              <div class="form-group">
                <label for="inv-skonto-percent">${T('Prozentsatz (%)')}</label>
                <input type="text" inputmode="decimal" id="inv-skonto-percent" value="${esc(skontoPercentValue)}" placeholder="${T('z. B. 2')}" aria-describedby="inv-skonto-hint" oninput="calculateTotals()">
              </div>
              <div class="form-group">
                <label for="inv-skonto-days">${T('Frist ab Rechnungsdatum (Tage)')}</label>
                <input type="text" inputmode="numeric" id="inv-skonto-days" value="${esc(skontoDaysValue)}" placeholder="${T('z. B. 10')}" aria-describedby="inv-skonto-hint" oninput="calculateTotals()">
              </div>
            </div>
            <p id="inv-skonto-hint" class="price-mode-hint" role="status">${T('Rabatt für schnelle Zahlung. Leer lassen, wenn Sie kein Skonto geben.')}</p>
            <p id="inv-skonto-double" class="price-mode-hint skonto-warning" hidden>${T('In den Zahlungsbedingungen steht ebenfalls ein Skonto. Bitte nehmen Sie es dort heraus, damit es nur einmal auf der Rechnung steht.')}</p>
          </fieldset>` : ''}

          ${!isOffer ? `
          <details id="inv-prepayments-section" ${initialPrepayments.length ? 'open' : ''} style="margin-top:14px; border:1px solid #e2e8f0; border-radius:8px; padding:10px 14px; background:#f8fafc;">
            <summary style="cursor:pointer; font-weight:600; font-size:13px; color:#334155;">${T('Anzahlungen / Abschläge abziehen (optional, Schlussrechnung · BT-113)')}</summary>
            <p style="font-size:11.5px; color:#64748b; margin:8px 0 10px 0;">
              ${T('Bereits geleistete Anzahlungen werden vom Zahlbetrag abgezogen (TotalPrepaidAmount / BT-113). Hinweis: Die umsatzsteuerliche Behandlung von Anzahlungs- und Schlussrechnungen liegt in Ihrer Verantwortung.')}
            </p>
            <div id="inv-prepayments-list" style="display:flex; flex-direction:column; gap:8px;">
              ${initialPrepayments.map(p => buildPrepaymentRowHtml(p)).join('')}
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="add-prepayment-row-btn" style="margin-top:8px;" onclick="addPrepaymentRow()">${T('+ Anzahlung / Abschlag hinzufügen')}</button>
          </details>` : ''}

          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:24px; padding-top:16px; border-top:1px solid var(--border);">
            <div id="inv-totals-display" style="font-size:14px; color:#475569;">
              ${T('Gesamt Netto:')} <b>110.00 €</b> ${T('| MwSt:')} <b>20.90 €</b> ${T('| Brutto:')} <b style="color:#0f172a; font-size:16px;">130.90 €</b>
            </div>
            <div style="display:flex; gap:10px;">
              ${isEditing ? `<button type="button" class="btn btn-secondary" onclick="showView('${backView}')">${T('Abbrechen')}</button>` : ''}
              <button type="button" class="btn btn-primary" id="save-document" onclick="saveNewInvoice()">${submitText}</button>
            </div>
          </div>
        </div>
        <div id="invoice-compliance-host"></div>
      `;
      invoiceDraftPrefill = null;
      calculateTotals();
      updateInvoiceItemBulkBar();
      refreshInvoiceCompliancePanel(inv, isOffer);
    }

    function refreshInvoiceCompliancePanel(inv, isOffer) {
      const host = document.getElementById('invoice-compliance-host');
      if (!host || !window.RechlyCompliance || isOffer) {
        if (host && isOffer) host.innerHTML = '';
        return;
      }
      const company = currentStore.company || {};
      const client = inv ? (currentStore.clients || []).find((c) => c.id === inv.client_id) : null;
      const selectedClientId = document.getElementById('inv-client')?.value;
      const liveClient = client || (currentStore.clients || []).find((c) => c.id === selectedClientId);
      const lineCount = document.querySelectorAll('#inv-items-body tr').length || (inv?.items || []).length || 0;
      host.innerHTML = window.RechlyCompliance.renderCompliancePanel({
        invoiceNumber: document.getElementById('inv-num')?.value || inv?.invoice_number,
        issueDate: document.getElementById('inv-date')?.value || inv?.issue_date,
        sellerName: company.name,
        sellerAddress: [company.address_line1 || company.street, company.postal_code || company.zip, company.city].filter(Boolean).join(', '),
        buyerName: liveClient?.name,
        buyerAddress: liveClient ? [liveClient.address_line1 || liveClient.street, liveClient.postal_code || liveClient.zip, liveClient.city].filter(Boolean).join(', ') : '',
        sellerTaxId: company.tax_number || company.steuernummer,
        sellerVatId: company.vat_id || company.ust_id,
        iban: company.bank_iban || company.iban,
        currency: 'EUR',
        totalGross: inv?.total_gross,
        lineCount,
        isSmallBusiness: Boolean(company.is_small_business),
        hasServicePeriod: Boolean(inv?.delivery_date || inv?.delivery_date_start || document.getElementById('inv-delivery')?.value),
        hasBuyerLeitwegOrVat: Boolean(liveClient?.leitweg_id || liveClient?.vat_id),
        reverseCharge: editorReverseCharge,
        zeroVatNeeded: editorNeedsZeroVatReason(),
        zeroVatReason: editorZeroVat?.reason,
        buyerVatId: liveClient?.vat_id,
      });
    }

    /** Reason for 0 % MwSt. below the positions; shown only while a line has 0 %. */
    function zeroVatBlockHtml() {
      const reason = editorZeroVat?.reason || '';
      // § 13b UStG has its own switch above; imported invoices can still carry it as a reason.
      const reasons = reason === 'reverse_charge' ? [reason, ...RechlyZeroVat.EDITOR_REASONS] : RechlyZeroVat.EDITOR_REASONS;
      const options = reasons.map(value => `<option value="${value}"${value === reason ? ' selected' : ''}>${esc(T(RechlyZeroVat.reasonInfo(value).label))}</option>`).join('');
      return `<div id="zero-vat-block" class="form-group zero-vat-block" hidden>
            <label for="inv-zero-vat">${T('Grund für 0 % Umsatzsteuer')}</label>
            <select id="inv-zero-vat" aria-describedby="zero-vat-help" onchange="setEditorZeroVatReason(this.value)">
              <option value="">${T('Bitte auswählen')}</option>
              ${options}
            </select>
            <p id="zero-vat-help" class="price-mode-hint">${esc(zeroVatHelpText())}</p>
            <div class="form-group" id="zero-vat-note-group"${reason === 'exempt' ? '' : ' hidden'}>
              <label for="inv-zero-vat-note">${T('Text auf der Rechnung')}</label>
              <input type="text" id="inv-zero-vat-note" maxlength="${RechlyZeroVat.MAX_NOTE_LENGTH}" value="${esc(editorZeroVat?.note || '')}" placeholder="${esc(T('z. B. Steuerfrei nach § 4 Nr. 21 UStG'))}">
            </div>
          </div>`;
    }
    function zeroVatHelpText() {
      const info = RechlyZeroVat.reasonInfo(editorZeroVat?.reason);
      return info
        ? T(info.help)
        : T('Bestimmt die Steuerkategorie in der E-Rechnung und den Hinweis auf dem PDF. Im Zweifel bitte die Steuerberatung fragen. Für § 13b UStG den Schalter über den Positionen nutzen.');
    }
    /** True while the invoice in the editor has a 0 % line that needs a reason (not with § 13b or § 19 UStG). */
    function editorNeedsZeroVatReason() {
      if (editorDocType === 'offer' || editorReverseCharge || currentStore.company?.is_small_business) return false;
      return [...document.querySelectorAll('#inv-items-body .item-vat')].some(input => {
        // An emptied field is still being typed.
        return String(input.value).trim() !== '' && parseDecimalInput(input.value) === 0;
      });
    }
    function updateZeroVatBlock() {
      const block = document.getElementById('zero-vat-block');
      if (!block || block.hidden === !editorNeedsZeroVatReason()) return;
      block.hidden = !block.hidden;
      const editing = editingInvoiceId ? (currentStore.invoices || []).find(i => i.id === editingInvoiceId) : null;
      refreshInvoiceCompliancePanel(editing, false);
    }
    function setEditorZeroVatReason(reason) {
      editorZeroVat = RechlyZeroVat.isZeroVatReason(reason) ? { reason } : null;
      const help = document.getElementById('zero-vat-help');
      if (help) help.textContent = zeroVatHelpText();
      const noteGroup = document.getElementById('zero-vat-note-group');
      if (noteGroup) noteGroup.hidden = reason !== 'exempt';
      const editing = editingInvoiceId ? (currentStore.invoices || []).find(i => i.id === editingInvoiceId) : null;
      refreshInvoiceCompliancePanel(editing, false);
    }
    /** What is saved with the invoice: the reason only while a 0 % line needs it. */
    function readEditorZeroVat() {
      if (!editorZeroVat || !editorNeedsZeroVatReason()) return null;
      const note = editorZeroVat.reason === 'exempt' ? (document.getElementById('inv-zero-vat-note')?.value.trim() || '') : '';
      return { reason: editorZeroVat.reason, ...(note ? { note } : {}) };
    }

    const PRICE_MODE_PREF_KEY = 'rechly.priceMode';
    /** Last price entry the user picked for new documents (net by default). */
    function preferredPriceMode() {
      try {
        return localStorage.getItem(PRICE_MODE_PREF_KEY) === 'gross' ? 'gross' : 'net';
      } catch {
        return 'net';
      }
    }
    function storePreferredPriceMode(mode) {
      try {
        localStorage.setItem(PRICE_MODE_PREF_KEY, mode);
      } catch {
        // Storage disabled: the choice still applies to this document.
      }
    }
    /** Net/gross switch above the positions (hidden for § 19 UStG, which has no VAT). */
    function priceModeToggleHtml() {
      if (currentStore.company?.is_small_business) return '';
      const button = (mode, label) => `<button type="button" data-price-mode="${mode}" aria-pressed="${editorPriceMode === mode}" class="${editorPriceMode === mode ? 'active' : ''}" onclick="setEditorPriceMode('${mode}')">${label}</button>`;
      return `<div class="price-mode-toggle" role="group" aria-label="${T('Preiseingabe')}"${editorReverseCharge ? ' hidden' : ''}>
                <span class="price-mode-label">${T('Preise:')}</span>
                ${button('net', T('Netto'))}${button('gross', T('Brutto'))}
              </div>`;
    }
    /** Unit price for the price field: net as stored, or the gross unit price in gross entry. */
    function editorDisplayPrice(netPrice, rate) {
      if (netPrice === '' || netPrice === null || netPrice === undefined) return '';
      const net = Number(netPrice);
      if (!Number.isFinite(net)) return netPrice;
      return editorPriceMode === 'gross' ? RechlyPrice.round4(RechlyPrice.grossUnitPrice(net, Number(rate) || 0)) : netPrice;
    }
    /** Net unit price of a row: the typed price, or its net part in gross entry. Invalid input is returned as typed. */
    function readRowNetPrice(tr, raw = tr.querySelector('.item-price')?.value) {
      const typed = parseDecimalInput(raw);
      if (!Number.isFinite(typed)) return raw;
      if (editorPriceMode !== 'gross') return typed;
      const rate = parseDecimalInput(tr.querySelector('.item-vat')?.value);
      return RechlyPrice.netUnitPriceFromGross(typed, Number.isFinite(rate) ? rate : 0);
    }
    /** Switch between net and gross entry; typed prices are converted (rounded to cents). */
    function setEditorPriceMode(mode) {
      const next = RechlyPrice.normalizePriceMode(mode);
      storePreferredPriceMode(next);
      if (next === editorPriceMode) return;
      document.querySelectorAll('#inv-items-body tr').forEach(tr => {
        const input = tr.querySelector('.item-price');
        const price = parseDecimalInput(input?.value);
        if (!input || !Number.isFinite(price)) return;
        const rateRaw = parseDecimalInput(tr.querySelector('.item-vat')?.value);
        const rate = Number.isFinite(rateRaw) ? rateRaw : 0;
        const converted = next === 'gross'
          ? RechlyPrice.cents(RechlyPrice.grossUnitPrice(price, rate))
          : RechlyPrice.cents(RechlyPrice.netUnitPriceFromGross(price, rate));
        input.value = String(converted);
      });
      editorPriceMode = next;
      document.querySelectorAll('.price-mode-toggle [data-price-mode]').forEach(btn => {
        const on = btn.dataset.priceMode === next;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      const header = document.getElementById('inv-price-header');
      if (header) header.textContent = next === 'gross' ? T('Einzelpreis brutto (€)') : T('Einzelpreis (€)');
      const hint = document.getElementById('price-mode-hint');
      if (hint) hint.hidden = next !== 'gross';
      calculateTotals();
    }

    /**
     * § 13b UStG on/off: every line goes to 0 % MwSt. (locked) and prices are net.
     * Switching off restores the rates the lines had. The main process enforces the same.
     */
    function setEditorReverseCharge(on) {
      const next = Boolean(on) && !currentStore.company?.is_small_business;
      if (next && editorPriceMode === 'gross') {
        // Convert the typed gross prices to net first; keep the user's preference for other documents.
        const preference = preferredPriceMode();
        setEditorPriceMode('net');
        storePreferredPriceMode(preference);
      }
      editorReverseCharge = next;
      document.querySelectorAll('#inv-items-body .item-vat').forEach(input => {
        if (next) {
          if (input.dataset.vatBefore === undefined) input.dataset.vatBefore = input.value;
          input.value = '0';
          input.readOnly = true;
          input.title = T('§ 13b UStG: 0 % MwSt.');
        } else {
          if (input.dataset.vatBefore !== undefined) input.value = input.dataset.vatBefore;
          delete input.dataset.vatBefore;
          input.readOnly = false;
          input.removeAttribute('title');
        }
      });
      const toggle = document.querySelector('.price-mode-toggle');
      if (toggle) toggle.hidden = next;
      const hint = document.getElementById('reverse-charge-hint');
      if (hint) hint.hidden = !next;
      const box = document.getElementById('inv-reverse-charge');
      if (box && box.checked !== next) box.checked = next;
      calculateTotals();
      const editing = editingInvoiceId ? (currentStore.invoices || []).find(i => i.id === editingInvoiceId) : null;
      refreshInvoiceCompliancePanel(editing, false);
    }
    function buildInvoiceItemRowHtml(item = {}, isPlaceholder = false) {
      const qty = item.quantity !== undefined ? item.quantity : 1;
      const unit = item.unit_of_measure !== undefined ? item.unit_of_measure : T('Stunde');
      const typedVat = item.tax_rate_percent !== undefined ? item.tax_rate_percent : (currentStore.company.is_small_business ? 0 : 19);
      // § 13b: 0 % and locked; the rate the line had before is kept to restore it when switched off.
      const vatBefore = editorReverseCharge ? (item.vat_before !== undefined && item.vat_before !== '' ? item.vat_before : typedVat) : undefined;
      const vat = editorReverseCharge ? 0 : typedVat;
      // Items always carry net prices; gross entry shows (and reads back) the gross unit price.
      const price = editorDisplayPrice(item.price !== undefined ? item.price : 0, vat);
      const dDate = item.delivery_date || '';
      const dUntil = item.delivery_date_until || '';
      const isDiscount = Boolean(item.is_discount);
      return `
        <tr${isPlaceholder ? ' data-placeholder="1"' : ''}${isDiscount ? ' data-discount="1"' : ''}>
          <td style="text-align:center;"><input type="checkbox" class="item-select-cb" aria-label="${T('Position auswählen')}" onchange="updateInvoiceItemBulkBar()"></td>
          <td>
            <input type="text" class="item-desc line-input" aria-label="${T('Bezeichnung')}" value="${esc(item.description || '')}">
            <textarea class="item-long-desc line-input" rows="${Math.min(6, Math.max(1, String(item.long_description || '').split('\n').length))}" maxlength="2000" aria-label="${T('Positionsbeschreibung (optional)')}" placeholder="${T('Beschreibung (optional, z. B. Artikel- oder EAN-Nr.) – erscheint unter der Bezeichnung')}">${esc(item.long_description || '')}</textarea>
            <div class="item-period-row">
              <span>${T('Leistungszeitraum (optional):')}</span>
              <input type="date" class="item-delivery-date line-input" value="${esc(dDate)}" title="${T('Leistungsdatum von')}" aria-label="${T('Leistungsdatum von')}">
              <span>–</span>
              <input type="date" class="item-delivery-until line-input" value="${esc(dUntil)}" title="${T('Leistungsdatum bis')}" aria-label="${T('Leistungsdatum bis')}">
            </div>
          </td>
          <td><input type="text" inputmode="decimal" class="item-qty line-input num" aria-label="${T('Menge')}" value="${esc(qty)}" oninput="calculateTotals()"></td>
          <td><input type="text" class="item-unit line-input" aria-label="${T('Einheit')}" value="${esc(unit)}"></td>
          <td><input type="text" inputmode="decimal" class="item-price line-input num" value="${esc(price)}" placeholder="${isDiscount ? '-50,00' : '0,00'}" step="0.01" aria-label="${T('Einzelpreis (€)')}" oninput="calculateTotals()"></td>
          <td><input type="text" inputmode="decimal" class="item-vat line-input num" aria-label="${T('MwSt %')}" value="${esc(vat)}"${editorReverseCharge ? ` readonly data-vat-before="${esc(vatBefore)}" title="${esc(T('§ 13b UStG: 0 % MwSt.'))}"` : ''} oninput="calculateTotals()"></td>
          <td>
            <div class="item-row-actions">
              <button type="button" class="btn btn-secondary btn-sm btn-icon" title="${T('Position duplizieren')}" aria-label="${T('Position duplizieren')}" onclick="duplicateInvoiceItemRow(this)">${icon('copy')}</button>
              <button type="button" class="btn btn-secondary btn-sm btn-icon" title="${T('Position löschen')}" aria-label="${T('Position löschen')}" onclick="removeInvoiceItemRow(this)">${icon('trash')}</button>
            </div>
          </td>
        </tr>
      `;
    }

    function createInvoiceItemRowElement(item = {}) {
      const tmp = document.createElement('tbody');
      tmp.innerHTML = buildInvoiceItemRowHtml(item).trim();
      return tmp.firstElementChild;
    }

    function readInvoiceItemRow(tr) {
      return {
        description: tr.querySelector('.item-desc')?.value ?? '',
        long_description: tr.querySelector('.item-long-desc')?.value ?? '',
        quantity: tr.querySelector('.item-qty')?.value ?? 1,
        unit_of_measure: tr.querySelector('.item-unit')?.value ?? T('Stunde'),
        price: readRowNetPrice(tr, tr.querySelector('.item-price')?.value ?? 0),
        tax_rate_percent: tr.querySelector('.item-vat')?.value ?? 0,
        vat_before: tr.querySelector('.item-vat')?.dataset.vatBefore,
        is_discount: tr.dataset.discount === '1',
        delivery_date: tr.querySelector('.item-delivery-date')?.value ?? '',
        delivery_date_until: tr.querySelector('.item-delivery-until')?.value ?? '',
      };
    }

    function addInvoiceItemRow(desc = '', qty = 1, unit = T('Stunde'), price = 0, vat = 19, dDate = '', dUntil = '', isDiscount = false, longDesc = '') {
      const tbody = document.getElementById('inv-items-body');
      if (!tbody) return;
      const tr = createInvoiceItemRowElement({
        description: desc,
        long_description: longDesc,
        quantity: qty,
        unit_of_measure: unit,
        price,
        tax_rate_percent: currentStore.company.is_small_business ? 0 : vat,
        is_discount: isDiscount,
        delivery_date: dDate,
        delivery_date_until: dUntil,
      });
      tbody.appendChild(tr);
      calculateTotals();
      updateInvoiceItemBulkBar();
      return tr;
    }

    function getDominantInvoiceVatRate() {
      if (currentStore.company?.is_small_business) return 0;
      const totalsByRate = new Map();
      document.querySelectorAll('#inv-items-body tr').forEach(tr => {
        const qty = parseDecimalInput(tr.querySelector('.item-qty')?.value);
        const price = parseDecimalInput(tr.querySelector('.item-price')?.value);
        const vat = parseDecimalInput(tr.querySelector('.item-vat')?.value);
        if (Number.isFinite(qty) && Number.isFinite(price) && Number.isFinite(vat) && qty * price > 0) {
          totalsByRate.set(vat, (totalsByRate.get(vat) || 0) + qty * price);
        }
      });
      if (!totalsByRate.size) return 19;
      let bestRate = 19;
      let bestTotal = -1;
      for (const [rate, total] of totalsByRate) {
        if (total > bestTotal) {
          bestTotal = total;
          bestRate = rate;
        }
      }
      return bestRate;
    }

    function addDiscountItemRow() {
      const rate = getDominantInvoiceVatRate();
      const tr = addInvoiceItemRow(T('Rabatt'), 1, T('Pauschal'), '', rate, '', '', true);
      const priceInput = tr?.querySelector('.item-price');
      if (priceInput) {
        priceInput.focus();
        priceInput.select();
      }
    }

    function duplicateInvoiceItemRow(btn) {
      const tr = btn?.closest('tr');
      if (!tr) return;
      const clone = createInvoiceItemRowElement(readInvoiceItemRow(tr));
      tr.insertAdjacentElement('afterend', clone);
      calculateTotals();
      updateInvoiceItemBulkBar();
    }

    function removeInvoiceItemRow(btn) {
      btn?.closest('tr')?.remove();
      calculateTotals();
      updateInvoiceItemBulkBar();
    }

    function toggleAllInvoiceItems(checked) {
      document.querySelectorAll('#inv-items-body .item-select-cb').forEach(cb => {
        cb.checked = checked;
      });
      updateInvoiceItemBulkBar();
    }

    function updateInvoiceItemBulkBar() {
      const all = [...document.querySelectorAll('#inv-items-body .item-select-cb')];
      const checkedCount = all.filter(cb => cb.checked).length;
      const selectAll = document.getElementById('inv-items-select-all');
      if (selectAll) {
        selectAll.checked = all.length > 0 && checkedCount === all.length;
        selectAll.indeterminate = checkedCount > 0 && checkedCount < all.length;
      }
      const bar = document.getElementById('inv-items-bulk-bar');
      const label = document.getElementById('inv-items-selected-count');
      if (bar) bar.style.display = checkedCount > 0 ? 'flex' : 'none';
      if (label) label.textContent = T('{0} ausgewählt', [checkedCount]);
    }

    function duplicateSelectedInvoiceItems() {
      const selectedRows = [...document.querySelectorAll('#inv-items-body tr')]
        .filter(tr => tr.querySelector('.item-select-cb')?.checked);
      if (!selectedRows.length) return;
      for (const tr of selectedRows) {
        const clone = createInvoiceItemRowElement(readInvoiceItemRow(tr));
        tr.insertAdjacentElement('afterend', clone);
        const cb = tr.querySelector('.item-select-cb');
        if (cb) cb.checked = false;
      }
      calculateTotals();
      updateInvoiceItemBulkBar();
      showToast(`${selectedRows.length} ${selectedRows.length === 1 ? T('Position') : T('Positionen')} dupliziert.`);
    }

    function deleteSelectedInvoiceItems() {
      const selectedRows = [...document.querySelectorAll('#inv-items-body tr')]
        .filter(tr => tr.querySelector('.item-select-cb')?.checked);
      if (!selectedRows.length) return;
      selectedRows.forEach(tr => tr.remove());
      calculateTotals();
      updateInvoiceItemBulkBar();
      showToast(`${selectedRows.length} ${selectedRows.length === 1 ? T('Position') : T('Positionen')} entfernt.`);
    }

    /** A saved product becomes name (bold) + optional description on the line. */
    function productLineTexts(product) {
      const name = String(product?.name || '').trim();
      const description = String(product?.description || '').replace(/\r\n?/g, '\n').trim();
      if (!name) return { description, long_description: '' };
      return { description: name, long_description: description && description !== name ? description : '' };
    }

    function addProductItem(productId) {
      const product = (currentStore.products || []).find(pr => pr.id === productId);
      if (!product) return;
      // Replace the untouched example row of a new document instead of adding below it.
      const placeholder = document.querySelector('#inv-items-body tr[data-placeholder="1"]');
      if (placeholder && placeholder.querySelector('.item-desc').value === T('Beratung und Konzeption')
          && Math.abs(Number(readRowNetPrice(placeholder)) - 110) < 1e-6 && placeholder.querySelector('.item-qty').value === '1') {
        placeholder.remove();
      }
      const vat = product.tax_rate_percent !== undefined ? product.tax_rate_percent : 19;
      const { description, long_description } = productLineTexts(product);
      addInvoiceItemRow(description, 1, product.unit_of_measure || T('Stück'), product.price || 0, vat, '', '', false, long_description);
      const lastQty = document.querySelector('#inv-items-body tr:last-child .item-qty');
      if (lastQty) { lastQty.focus(); lastQty.select(); }
    }

    function onInvoiceDocumentTypeChange() {
      const docType = document.getElementById('inv-doc-type')?.value || 'invoice';
      const isCredit = docType === 'credit_note';
      const numGroup = document.getElementById('inv-preceding-num-group');
      const dateGroup = document.getElementById('inv-preceding-date-group');
      if (numGroup) numGroup.style.display = isCredit ? 'flex' : 'none';
      if (dateGroup) dateGroup.style.display = isCredit ? 'flex' : 'none';
      const skontoSection = document.getElementById('inv-skonto-section');
      if (skontoSection) skontoSection.hidden = isCredit;
      if (!editingInvoiceId) {
        const numInput = document.getElementById('inv-num');
        if (numInput) {
          if (isCredit && !numInput.value.startsWith('GS-')) {
            numInput.value = getCalculatedNextCreditNoteNumber();
          } else if (!isCredit && numInput.value.startsWith('GS-')) {
            numInput.value = getCalculatedNextInvoiceNumber();
          }
        }
      }
      calculateTotals();
    }

    function buildPrepaymentRowHtml(prep = {}) {
      return `
        <div class="prepayment-row" style="display:grid; grid-template-columns: 140px 120px 1fr 1fr auto; gap:8px; align-items:center;">
          <input type="date" class="prep-date" value="${esc(prep.date || localToday())}" title="${T('Zahlungsdatum')}">
          <input type="text" inputmode="decimal" class="prep-amount" value="${esc(prep.amount !== undefined ? prep.amount : '')}" placeholder="${T('Betrag (€)')}" oninput="calculateTotals()">
          <input type="text" class="prep-inv-num" maxlength="200" value="${esc(prep.invoice_number || '')}" placeholder="${T('Abschlags-Nr. (optional)')}">
          <input type="text" class="prep-ref" maxlength="200" value="${esc(prep.reference || '')}" placeholder="${T('Verwendungszweck / Hinweis')}">
          <button type="button" class="btn btn-secondary btn-sm btn-icon" style="color:#ef4444;" title="${T('Anzahlung entfernen')}" aria-label="${T('Anzahlung entfernen')}" onclick="this.closest('.prepayment-row').remove(); calculateTotals();">${icon('trash')}</button>
        </div>
      `;
    }

    function addPrepaymentRow(prep = {}) {
      const list = document.getElementById('inv-prepayments-list');
      if (!list) return;
      const wrap = document.createElement('div');
      wrap.innerHTML = buildPrepaymentRowHtml(prep).trim();
      list.appendChild(wrap.firstElementChild);
      calculateTotals();
    }

    function readPrepaymentsFromDom() {
      const result = [];
      document.querySelectorAll('#inv-prepayments-list .prepayment-row').forEach(row => {
        const date = row.querySelector('.prep-date')?.value?.trim() || '';
        const amtRaw = row.querySelector('.prep-amount')?.value?.trim() || '';
        const invNum = row.querySelector('.prep-inv-num')?.value?.trim() || '';
        const ref = row.querySelector('.prep-ref')?.value?.trim() || '';
        if (!amtRaw && !invNum && !ref) return;
        const amount = parseDecimalInput(amtRaw);
        result.push({
          date,
          amount,
          ...(invNum ? { invoice_number: invNum } : {}),
          ...(ref ? { reference: ref } : {}),
        });
      });
      return result;
    }

    // An entered 0 means the same as an empty field: no Skonto.
    function readSkontoField(id) {
      const raw = document.getElementById(id)?.value?.trim();
      const value = raw ? parseDecimalInput(raw) : null;
      return value === 0 ? null : value;
    }
    /** Skonto as entered in the editor; none for offers and credit notes. `fieldId`: the field to correct. */
    function checkSkontoFields() {
      if (editorDocType !== 'invoice' || document.getElementById('inv-doc-type')?.value === 'credit_note') return { terms: null, problem: null };
      const percent = readSkontoField('inv-skonto-percent');
      const result = RechlySkonto.checkSkonto({
        percent,
        days: readSkontoField('inv-skonto-days'),
        issueDate: document.getElementById('inv-date')?.value,
        dueDate: document.getElementById('inv-due')?.value,
      });
      const percentWrong = result.problem === 'percent' || (result.problem === 'incomplete' && percent === null);
      return { ...result, fieldId: percentWrong ? 'inv-skonto-percent' : 'inv-skonto-days' };
    }
    function setSkontoFields(percent, days) {
      const percentInput = document.getElementById('inv-skonto-percent');
      const daysInput = document.getElementById('inv-skonto-days');
      if (percentInput) percentInput.value = String(percent ?? '').replace('.', ',');
      if (daysInput) daysInput.value = String(days ?? '');
    }
    /** Shows the sentence exactly as it is printed, or what is wrong with the entered values. */
    function refreshSkontoHint(totalGross, prepayments) {
      const hint = document.getElementById('inv-skonto-hint');
      if (!hint) return;
      const { terms, problem } = checkSkontoFields();
      const sentence = terms && skontoSentence({
        issue_date: document.getElementById('inv-date')?.value, total_gross: totalGross, prepayments, skonto_percent: terms.percent, skonto_days: terms.days,
      });
      hint.classList.toggle('skonto-error', Boolean(problem) && problem !== 'incomplete');
      hint.textContent = problem
        ? T(RechlySkonto.SKONTO_PROBLEM_MESSAGES[problem])
        : sentence ? `${T('So steht es auf der Rechnung:')} ${sentence}` : T('Rabatt für schnelle Zahlung. Leer lassen, wenn Sie kein Skonto geben.');
      document.getElementById('inv-skonto-double').hidden = !/skonto/i.test(document.getElementById('inv-terms')?.value || '');
    }

    function calculateTotals() {
      const roundCents = n => {
        const r = Math.round((n + Number.EPSILON) * 100) / 100;
        return r === 0 ? 0 : r;
      };
      const items = [...document.querySelectorAll('#inv-items-body tr')].map(tr => {
        const qtyRaw = parseDecimalInput(tr.querySelector('.item-qty')?.value);
        const priceRaw = Number(readRowNetPrice(tr));
        const vatRaw = parseDecimalInput(tr.querySelector('.item-vat')?.value);
        return {
          quantity: Number.isFinite(qtyRaw) ? qtyRaw : 0,
          price: Number.isFinite(priceRaw) ? priceRaw : 0,
          tax_rate_percent: Number.isFinite(vatRaw) ? vatRaw : 0,
        };
      });
      // Same math as the main process: net prices → VAT per rate; gross prices → gross totals as typed.
      const totals = RechlyPrice.documentTotals(items, editorPriceMode);
      const subtotal = totals.subtotal;
      const totalVat = totals.total_vat;
      const gross = totals.total_gross;
      const prepayments = readPrepaymentsFromDom();
      const totalPrepaid = roundCents(prepayments.reduce((acc, p) => acc + (Number.isFinite(p.amount) && p.amount > 0 ? roundCents(p.amount) : 0), 0));
      const duePayable = roundCents(gross - totalPrepaid);
      updateZeroVatBlock();
      const el = document.getElementById('inv-totals-display');
      if (el) {
        const prepaidInfo = totalPrepaid > 0
          ? ` ${T('| Abschläge:')} <b>−${money(totalPrepaid)}</b> ${T('| Noch zu zahlen:')} <b style="color:#2563eb; font-size:16px;">${money(duePayable)}</b>`
          : '';
        el.innerHTML = `${T('Gesamt Netto:')} <b>${money(subtotal)}</b> ${T('| MwSt:')} <b>${money(totalVat)}</b> ${T('| Brutto:')} <b style="color:#0f172a; font-size:16px;">${money(gross)}</b>${prepaidInfo}`;
      }
      refreshSkontoHint(gross, prepayments);
      return { subtotal, totalVat, totalGross: gross, totalPrepaid, duePayable };
    }

    async function executeAiQuickFill() {
      const input = document.getElementById('ai-quick-text');
      const text = input?.value?.trim();
      if (!text) return;

      const btn = document.getElementById('ai-quick-btn');
      btn.innerText = T('Analysiere mit KI...');
      btn.disabled = true;

      try {
        const res = await window.rechly.parseInvoiceDraft(
          text,
          currentStore.clients || [],
          currentStore.company.is_small_business
        );
        const parsed = res.parsed;
        if (parsed.client_id) {
          document.getElementById('inv-client').value = parsed.client_id;
        }
        if (parsed.due_days && editorDocType === 'invoice') {
          const dueInput = document.getElementById('inv-due');
          dueInput.value = RechlyDocStyle.addIsoDays(document.getElementById('inv-date').value || localToday(), parsed.due_days);
          dueInput.dataset.auto = '';
        }
        if (parsed.payment_terms) {
          document.getElementById('inv-terms').value = parsed.payment_terms;
        }
        if (parsed.skonto_percent) {
          if (editorDocType === 'invoice') setSkontoFields(parsed.skonto_percent, parsed.skonto_days);
          else {
            // Offers have no Skonto fields: it stays part of the terms.
            const percent = formatPercentLabel(parsed.skonto_percent);
            const terms = document.getElementById('inv-terms');
            terms.value = `${terms.value} ${parsed.skonto_days ? `${percent} Skonto bei Zahlung innerhalb von ${parsed.skonto_days} Tagen.` : `${percent} Skonto.`}`.trim();
          }
        }
        if (parsed.items && parsed.items.length > 0) {
          const tbody = document.getElementById('inv-items-body');
          tbody.innerHTML = '';
          parsed.items.forEach(it => {
            addInvoiceItemRow(it.description, it.quantity, it.unit_of_measure, it.price, it.tax_rate_percent);
          });
        }
        calculateTotals();
        showToast(T('Entwurf generiert via {0}', [res.model || 'KI']));
      } catch (err) {
        alert(T('Fehler bei der Schnellerfassung: ') + err.message);
      } finally {
        btn.innerText = T('Ausfüllen');
        btn.disabled = false;
      }
    }

    function validateDocumentEditor() {
      const check = (id, message, predicate) => { const element = document.getElementById(id); return predicate(element.value.trim()) ? null : {element, message}; };
      let error = check('inv-client', T('Bitte wählen Sie einen Kunden aus.'), Boolean)
        || check('inv-num', T('Bitte geben Sie eine Dokumentnummer an.'), Boolean)
        || check('inv-date', T('Bitte geben Sie ein gültiges Rechnungsdatum an.'), v => /^\d{4}-\d{2}-\d{2}$/.test(v))
        || check('inv-due', T('Die Fälligkeit darf nicht vor dem Rechnungsdatum liegen.'), v => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= document.getElementById('inv-date').value);
      if (error) return error;
      const isOffer = editorDocType === 'offer';
      if (!isOffer) {
        const dStart = document.getElementById('inv-delivery-date')?.value?.trim();
        const dEnd = document.getElementById('inv-delivery-until')?.value?.trim();
        if (dStart && !/^\d{4}-\d{2}-\d{2}$/.test(dStart)) {
          return { element: document.getElementById('inv-delivery-date'), message: T('Bitte geben Sie ein gültiges Leistungsdatum ein.') };
        }
        if (dEnd && !/^\d{4}-\d{2}-\d{2}$/.test(dEnd)) {
          return { element: document.getElementById('inv-delivery-until'), message: T('Bitte geben Sie ein gültiges Enddatum für den Leistungszeitraum ein.') };
        }
        if (dStart && dEnd && dEnd < dStart) {
          return { element: document.getElementById('inv-delivery-until'), message: T('Das Enddatum des Leistungszeitraums darf nicht vor dem Beginn liegen.') };
        }
      }
      const docs = (isOffer ? currentStore.offers : currentStore.invoices) || [];
      const number = document.getElementById('inv-num').value.trim();
      if (docs.some(d => d.id !== (isOffer ? editingOfferId : editingInvoiceId) && (isOffer ? d.offer_number : d.invoice_number) === number)) return {element:document.getElementById('inv-num'), message:T('Diese Dokumentnummer ist bereits vergeben.')};
      const rows = [...document.querySelectorAll('#inv-items-body tr')];
      if (!rows.length) return {message:T('Bitte fügen Sie mindestens eine Position hinzu.')};
      for (const row of rows) {
        const descEl = row.querySelector('.item-desc');
        if (!descEl.value.trim().length) return { element: descEl, message: T('Bitte beschreiben Sie jede Position.') };
        const qtyEl = row.querySelector('.item-qty');
        const qty = parseDecimalInput(qtyEl.value);
        if (qtyEl.value.trim() === '' || !Number.isFinite(qty) || qty === 0) {
          return { element: qtyEl, message: T('Die Menge muss eine gültige Zahl ungleich null sein.') };
        }
        const priceEl = row.querySelector('.item-price');
        const price = parseDecimalInput(priceEl.value);
        if (priceEl.value.trim() === '' || !Number.isFinite(price)) {
          return { element: priceEl, message: T('Bitte geben Sie einen gültigen Preis ein.') };
        }
        if (qty < 0 && price < 0) {
          return { element: priceEl, message: T('Menge und Preis dürfen nicht beide negativ sein.') };
        }
        const vatEl = row.querySelector('.item-vat');
        const vat = parseDecimalInput(vatEl.value);
        if (vatEl.value.trim() === '' || !Number.isFinite(vat) || vat < 0 || vat > 100) {
          return { element: vatEl, message: T('Der Steuersatz muss zwischen 0 und 100 liegen.') };
        }
      }
      if (editorNeedsZeroVatReason() && !editorZeroVat) {
        return { element: document.getElementById('inv-zero-vat'), message: T('Mindestens eine Position hat 0 %. Bitte den Grund auswählen.') };
      }
      const totals = calculateTotals();
      if (totals.totalGross < 0) {
        return { message: T('Der Gesamtbetrag darf nicht negativ sein.') };
      }
      if (!isOffer) {
        const preps = readPrepaymentsFromDom();
        for (const prep of preps) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(prep.date)) {
            return { message: T('Bitte geben Sie ein gültiges Datum für jede Anzahlung an.') };
          }
          if (!Number.isFinite(prep.amount) || prep.amount <= 0) {
            return { message: T('Der Betrag jeder Anzahlung muss größer als null sein.') };
          }
        }
        if (totals.totalPrepaid > totals.totalGross) {
          return { message: T('Die Summe der Anzahlungen darf den Bruttobetrag nicht übersteigen.') };
        }
        const skonto = checkSkontoFields();
        if (skonto.problem) {
          return { element: document.getElementById(skonto.fieldId), message: T(RechlySkonto.SKONTO_PROBLEM_MESSAGES[skonto.problem]) };
        }
      }
      const introEl = document.getElementById('inv-intro');
      if (introEl && introEl.value.replace(/\r\n?/g, '\n').trim().length > MAX_INTRO_TEXT_LENGTH) {
        return { element: introEl, message: T('Der Einleitungstext darf maximal {0} Zeichen lang sein.', [MAX_INTRO_TEXT_LENGTH]) };
      }
      for (const [id, label] of [
        ['inv-po-ref', T('Die Bestellnummer')],
        ['inv-delivery-note-ref', T('Die Lieferscheinnummer')],
        ['inv-project-ref', T('Die Projekt-/Bauvorhaben-Referenz')],
        ['inv-contract-ref', T('Die Vertragsnummer')],
        ['inv-buyer-ref', T('Das Aktenzeichen / die Käuferreferenz')],
      ]) {
        const el = document.getElementById(id);
        if (!el) continue;
        const val = el.value.trim();
        if (val.length > 200) return { element: el, message: T('{0} darf maximal 200 Zeichen lang sein.', [label]) };
        if (/[\x00-\x1F\x7F]/.test(val)) return { element: el, message: T('{0} darf keine Steuerzeichen enthalten.', [label]) };
      }
      return null;
    }

    /** Export refused because a detail is missing: a hint for the user, not a failure. */
    function isIncompleteEInvoiceError(message) {
      const text = String(message);
      return text.includes('BR-CO-26') || /^(E-Rechnung unvollständig|E-invoice incomplete)/.test(text);
    }

    let savingDocument = false;
    /** `payment` comes from the payment window when an invoice with Skonto is saved as paid. */
    async function saveNewInvoice(payment) {
      if (savingDocument) return;
      const invalid = validateDocumentEditor();
      if (invalid) { showToast(invalid.message, 'error'); invalid.element?.focus(); return; }
      savingDocument = true;
      const saveButton = document.getElementById('save-document');
      saveButton.disabled = true;
      try {
        const clientId = document.getElementById('inv-client').value;
        if (!clientId) { showToast(T('Bitte wählen Sie einen Kunden aus.'), 'error'); return; }

        const items = [];
        document.querySelectorAll('#inv-items-body tr').forEach(tr => {
          const desc = tr.querySelector('.item-desc').value.trim();
          const longDesc = (tr.querySelector('.item-long-desc')?.value || '').replace(/\r\n?/g, '\n').trim();
          let qty = parseDecimalInput(tr.querySelector('.item-qty').value);
          let price = Number(readRowNetPrice(tr));
          const vat = parseDecimalInput(tr.querySelector('.item-vat').value) || 0;
          const unit = tr.querySelector('.item-unit').value.trim() || T('Stück');
          const itDDate = tr.querySelector('.item-delivery-date')?.value?.trim();
          const itDUntil = tr.querySelector('.item-delivery-until')?.value?.trim();
          if (!Number.isFinite(qty) || qty === 0) qty = 1;
          if (!Number.isFinite(price)) price = 0;
          if (qty < 0 && price > 0) {
            qty = Math.abs(qty);
            price = -price;
          }
          if (desc) {
            const itObj = {
              description: desc,
              quantity: qty,
              unit_of_measure: unit,
              price,
              tax_rate_percent: vat,
            };
            if (longDesc) itObj.long_description = longDesc;
            if (tr.dataset.discount === '1') itObj.is_discount = true;
            if (itDDate) itObj.delivery_date = itDDate;
            if (itDUntil) itObj.delivery_date_until = itDUntil;
            items.push(itObj);
          }
        });

        const totals = calculateTotals();
        const deliveryDate = document.getElementById('inv-delivery-date')?.value?.trim();
        const deliveryDateUntil = document.getElementById('inv-delivery-until')?.value?.trim();
        const introEl = document.getElementById('inv-intro');
        const introText = introEl ? introEl.value.replace(/\r\n?/g, '\n').trim() : undefined;
        const poRef = document.getElementById('inv-po-ref')?.value.trim() || '';
        const projectRef = document.getElementById('inv-project-ref')?.value.trim() || '';
        const contractRef = document.getElementById('inv-contract-ref')?.value.trim() || '';
        const buyerRef = document.getElementById('inv-buyer-ref')?.value.trim() || '';
        const refPatch = {
          purchase_order_ref: poRef,
          project_ref: projectRef,
          contract_ref: contractRef,
          buyer_reference: buyerRef,
        };
        let invoiceEInvoice;
        if (editorDocType !== 'offer') {
          const buyerGlnVal = document.getElementById('inv-buyer-gln-value')?.value.trim() || '';
          const buyerGlnScheme = document.getElementById('inv-buyer-gln-scheme')?.value || '';
          const delivName = document.getElementById('inv-deliv-name')?.value.trim() || '';
          const delivStreet = document.getElementById('inv-deliv-street')?.value.trim() || '';
          const delivPlz = document.getElementById('inv-deliv-plz')?.value.trim() || '';
          const delivCity = document.getElementById('inv-deliv-city')?.value.trim() || '';
          const delivCountry = (document.getElementById('inv-deliv-country')?.value.trim() || 'DE').toUpperCase();
          const delivGlnVal = document.getElementById('inv-deliv-gln-value')?.value.trim() || '';
          const delivGlnScheme = document.getElementById('inv-deliv-gln-scheme')?.value || '';
          const builtEInvoice = {};
          if (buyerGlnVal) {
            builtEInvoice.buyer_identifier = validatePartyIdentifierInput(buyerGlnVal, buyerGlnScheme);
          }
          if (currentStore.company?.seller_identifier?.value) {
            builtEInvoice.seller_identifier = currentStore.company.seller_identifier;
          }
          if (delivName || delivStreet || delivPlz || delivCity || delivGlnVal) {
            if (!delivName || !delivStreet || !delivPlz || !delivCity || !/^[A-Z]{2}$/.test(delivCountry)) {
              showToast(T('Lieferort: Name, Straße, PLZ, Ort und zweistelliges Länderkürzel erforderlich.'), 'error');
              return;
            }
            builtEInvoice.delivery = {
              name: delivName,
              street: delivStreet,
              postal_code: delivPlz,
              city: delivCity,
              country: delivCountry,
              ...(delivGlnVal ? { identifier: validatePartyIdentifierInput(delivGlnVal, delivGlnScheme) } : {}),
            };
          }
          const zeroVat = readEditorZeroVat();
          if (zeroVat) builtEInvoice.zero_vat = zeroVat;
          if (Object.keys(builtEInvoice).length) invoiceEInvoice = builtEInvoice;
        }
        const docTypeSelected = editorDocType !== 'offer' ? (document.getElementById('inv-doc-type')?.value || 'invoice') : undefined;
        const precedingNum = editorDocType !== 'offer' ? (document.getElementById('inv-preceding-num')?.value.trim() || '') : '';
        const precedingDate = editorDocType !== 'offer' ? (document.getElementById('inv-preceding-date')?.value.trim() || '') : '';
        const prepayments = editorDocType !== 'offer' ? readPrepaymentsFromDom() : [];
        const invoiceData = {
          client_id: clientId,
          document_type: docTypeSelected,
          preceding_invoice_number: precedingNum,
          preceding_invoice_date: precedingDate,
          prepayments: prepayments.length ? prepayments : null,
          invoice_number: document.getElementById('inv-num').value.trim(),
          issue_date: document.getElementById('inv-date').value,
          due_date: document.getElementById('inv-due').value,
          payment_terms: document.getElementById('inv-terms').value,
          ...(introText !== undefined ? { intro_text: introText } : {}),
          ...refPatch,
          e_invoice: invoiceEInvoice || null,
          price_mode: editorPriceMode,
          items,
          subtotal: totals.subtotal,
          total_vat: totals.totalVat,
          total_gross: totals.totalGross,
          status: document.getElementById('inv-status').value,
        };
        if (deliveryDate) invoiceData.delivery_date = deliveryDate;
        if (deliveryDateUntil) invoiceData.delivery_date_until = deliveryDateUntil;
        if (editorDocType !== 'offer') {
          invoiceData.delivery_note_ref = document.getElementById('inv-delivery-note-ref')?.value.trim() || '';
          invoiceData.reverse_charge = editorReverseCharge;
          if (editorReverseCharge) invoiceData.price_mode = 'net';
          const { terms } = checkSkontoFields();
          invoiceData.skonto_percent = terms ? terms.percent : null;
          invoiceData.skonto_days = terms ? terms.days : null;
        }

        if (editorDocType === 'offer') {
          const offerData = {
            client_id: invoiceData.client_id,
            offer_number: invoiceData.invoice_number,
            issue_date: invoiceData.issue_date,
            valid_until: invoiceData.due_date,
            payment_terms: invoiceData.payment_terms,
            ...(introText !== undefined ? { intro_text: introText } : {}),
            ...refPatch,
            price_mode: editorPriceMode,
            items,
            subtotal: totals.subtotal,
            total_vat: totals.totalVat,
            total_gross: totals.totalGross,
            status: invoiceData.status,
          };
          if (editingOfferId) {
            await window.rechly.updateOffer(editingOfferId, offerData);
            showToast(T('Angebot erfolgreich aktualisiert!'));
          } else {
            await window.rechly.createOffer(offerData);
            showToast(T('Angebot erfolgreich gespeichert!'));
          }
          currentStore = await window.rechly.getStore();
          updateBadges();
          showView('offers');
          return;
        }

        const previousStatus = editingInvoiceId ? normalizeInvoiceStatus((currentStore.invoices || []).find(i => i.id === editingInvoiceId)?.status) : 'draft';
        if (!payment && previousStatus === 'draft' && invoiceData.status !== 'draft') {
          const limitWarning = smallBusinessCrossingWarning({ ...invoiceData, id: editingInvoiceId || undefined });
          if (limitWarning && !confirm(`${limitWarning}\n\n${T('Trotzdem speichern?')}`)) return;
        }
        if (previousStatus !== 'paid' && invoiceData.status === 'paid') {
          if (!payment) {
            openPaymentModal(invoiceData, details => saveNewInvoice(details));
            return;
          }
          Object.assign(invoiceData, payment);
        }

        if (editingInvoiceId) {
          await window.rechly.updateInvoice(editingInvoiceId, invoiceData);
          showToast(T('Rechnung erfolgreich aktualisiert!'));
          editingInvoiceId = null;
        } else {
          await window.rechly.createInvoice(invoiceData);
          showToast(T('Rechnung erfolgreich gespeichert!'));
        }

        currentStore = await window.rechly.getStore();
        updateBadges();
        showView('invoices');
      } catch (error) {
        showToast(T('Speichern fehlgeschlagen. Ihre Eingaben bleiben erhalten. ') + error.message, 'error');
      } finally {
        savingDocument = false;
        if (saveButton.isConnected) saveButton.disabled = false;
      }
    }

    async function deleteInvoice(id) {
      if (isInvoiceLocked((currentStore.invoices || []).find(i => i.id === id))) {
        showToast(T(LOCKED_INVOICE_HINT), 'warning');
        return;
      }
      if (confirm(T('Rechnungsentwurf wirklich löschen?'))) {
        try {
          await window.rechly.deleteInvoice(id);
          currentStore = await window.rechly.getStore();
          updateBadges();
          showToast(T('Rechnung gelöscht'));
          showView('invoices');
        } catch (error) { showToast(error.message, 'error'); }
      }
    }

    // ─── Export Actions ───
    async function exportXRechnung(id) {
      try {
        const res = await window.rechly.exportXRechnung(id);
        if (res?.success) showToast(T('XRechnung 3.0 XML erfolgreich gespeichert!'));
        else if (res?.error) showToast(res.error, isIncompleteEInvoiceError(res.error) ? 'warning' : 'error');
      } catch (err) {
        showToast(err?.message || T('XRechnung-Export fehlgeschlagen.'), 'error');
      }
    }

    async function exportZugferd(id) {
      const modal = document.getElementById('print-modal');
      const wasOpen = modal?.style.display === 'flex' && activePreviewKind === 'invoice' && activePreviewInvoiceId === id;
      try {
        if (!wasOpen) {
          await previewDocument('invoice', id);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        const res = await window.rechly.exportZugferd(id);
        if (res?.success) {
          showToast(T('ZUGFeRD 2.3 PDF (PDF/A-3) erfolgreich gespeichert!'));
        } else if (res?.error) {
          showToast(res.error, isIncompleteEInvoiceError(res.error) ? 'warning' : 'error');
        }
      } catch (err) {
        showToast(err?.message || T('ZUGFeRD-Export fehlgeschlagen.'), 'error');
      } finally {
        if (!wasOpen) closePrintModal();
      }
    }

    /**
     * "Per E-Mail senden": opens the preview if needed, saves the PDF, shows it in the
     * folder and opens a new message in the default mail program (address, subject, text).
     */
    async function sendInvoiceByEmail(id) {
      const modal = document.getElementById('print-modal');
      const wasOpen = modal?.style.display === 'flex' && activePreviewKind === 'invoice' && activePreviewInvoiceId === id;
      try {
        if (!wasOpen) {
          await previewDocument('invoice', id);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        const res = await window.rechly.emailInvoice(id);
        if (res?.success) {
          if (!res.mailOpened) {
            showToast(T('PDF gespeichert. Es konnte kein E-Mail-Programm geöffnet werden. Bitte hängen Sie die PDF-Datei in Ihrem E-Mail-Programm selbst an.'), 'warning');
          } else {
            showToast(T('PDF gespeichert und Ordner geöffnet. Ihr E-Mail-Programm öffnet eine neue Nachricht: Bitte hängen Sie die PDF-Datei an.') + (res.hasRecipient ? '' : ' ' + T('Beim Kunden ist keine E-Mail-Adresse hinterlegt.')));
          }
        } else if (res?.error) {
          showToast(res.error, 'error');
        }
      } catch (err) {
        showToast(err?.message || T('E-Mail konnte nicht vorbereitet werden.'), 'error');
      } finally {
        if (!wasOpen) closePrintModal();
      }
    }

    let activePreviewInvoiceId = null;
    let activePreviewKind = 'invoice';

    const MAX_INTRO_TEXT_LENGTH = 1000;
    const INTRO_PRESETS = {
      invoice: {
        wir: 'Sehr geehrte Damen und Herren, wir bedanken uns für Ihren Auftrag und stellen folgende Positionen in Rechnung:',
        ich: 'Sehr geehrte Damen und Herren, ich bedanke mich für Ihren Auftrag und stelle folgende Positionen in Rechnung:',
        none: '',
      },
      offer: {
        wir: 'Sehr geehrte Damen und Herren, vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen folgende Leistungen an:',
        ich: 'Sehr geehrte Damen und Herren, vielen Dank für Ihre Anfrage. Gerne biete ich Ihnen folgende Leistungen an:',
        none: '',
      },
    };

    /** Closing texts offered as a suggestion in the settings (stored German, printed in the document language). */
    const CLOSING_PRESETS = {
      invoice: 'Vielen Dank für Ihren Auftrag.\nMit freundlichen Grüßen',
      offer: 'Wir freuen uns auf Ihren Auftrag.\nMit freundlichen Grüßen',
    };

    /**
     * Built-in German texts that Rechly writes into documents by default (intro
     * presets, standard payment terms). They are stored in German; a document in
     * another language shows them translated. Texts the user wrote stay as written.
     */
    const BUILTIN_DOCUMENT_TEXTS = new Set([
      ...Object.values(INTRO_PRESETS.invoice), ...Object.values(INTRO_PRESETS.offer),
      'Sehr geehrte Damen und Herren, wir schreiben Ihnen folgende Positionen gut:',
      'Zahlbar innerhalb von 14 Tagen ohne Abzug.', 'Zahlbar innerhalb von 14 Tagen.',
      'Sofort zahlbar ohne Abzug.', CLOSING_PRESETS.invoice, CLOSING_PRESETS.offer,
    ].filter(Boolean));
    function docBuiltinText(text) {
      const value = String(text ?? '');
      if (BUILTIN_DOCUMENT_TEXTS.has(value.trim())) return DT(value.trim());
      // Standard sentence written by the "Zahlungsziel in Tagen" setting.
      const days = /^Zahlbar innerhalb von (\d{1,3}) Tagen ohne Abzug\.$/.exec(value.trim());
      return days ? DT('Zahlbar innerhalb von {0} Tagen ohne Abzug.', [days[1]]) : value;
    }

    function resolveDocumentIntroText(kind, docIntroText, comp) {
      const safeKind = kind === 'offer' ? 'offer' : 'invoice';
      if (typeof docIntroText === 'string') {
        return docBuiltinText(docIntroText.replace(/\r\n?/g, '\n').trim());
      }
      const companyDefault = safeKind === 'offer' ? comp?.intro_text_offer : comp?.intro_text_invoice;
      if (typeof companyDefault === 'string') {
        return docBuiltinText(companyDefault.replace(/\r\n?/g, '\n').trim());
      }
      return DT(INTRO_PRESETS[safeKind].wir);
    }

    function formatIntroHtml(text) {
      const cleaned = String(text ?? '').replace(/\r\n?/g, '\n').trim();
      if (!cleaned) return '';
      return esc(cleaned).replace(/\n/g, '<br>');
    }

    function setDocumentIntroField(value) {
      const el = document.getElementById('inv-intro');
      if (el) el.value = value ?? '';
    }

    function applySettingsIntroPreset(kind, preset) {
      const id = kind === 'offer' ? 'set-intro-offer' : 'set-intro-invoice';
      const el = document.getElementById(id);
      if (!el) return;
      el.value = DT(INTRO_PRESETS[kind === 'offer' ? 'offer' : 'invoice'][preset] ?? '');
    }

    /** Labels of the printed document, in the document language (rebuilt for every preview). */
    function buildPrintLabels() { return {
      invoice: {
        number: DT('Rechnungs-Nr.'), date: DT('Rechnungsdatum'), due: DT('Zahlbar bis'), dueShort: DT('Fälligkeitsdatum'), dueCaps: DT('FÄLLIGKEIT'),
        title: DT('Rechnung'), titleCaps: DT('RECHNUNG'), recipientCaps: DT('RECHNUNGSEMPFÄNGER'), detailsCaps: DT('RECHNUNGSDETAILS'),
        intro: DT(INTRO_PRESETS.invoice.wir),
        total: DT('Zahlbetrag:'), paymentBox: DT('💳 Zahlungsanweisung & Bankverbindung'), showDelivery: true,
      },
      offer: {
        number: DT('Angebots-Nr.'), date: DT('Angebotsdatum'), due: DT('Gültig bis'), dueShort: DT('Gültig bis'), dueCaps: DT('GÜLTIG BIS'),
        title: DT('Angebot'), titleCaps: DT('ANGEBOT'), recipientCaps: DT('EMPFÄNGER'), detailsCaps: DT('ANGEBOTSDETAILS'),
        intro: DT(INTRO_PRESETS.offer.wir),
        total: DT('Angebotssumme:'), paymentBox: DT('💳 Zahlungsbedingungen & Bankverbindung'), showDelivery: false, isCreditNote: false,
      },
      credit_note: {
        number: DT('Gutschrift-Nr.'), date: DT('Gutschriftdatum'), due: DT('Datum'), dueShort: DT('Datum'), dueCaps: DT('DATUM'),
        title: DT('Gutschrift'), titleCaps: DT('GUTSCHRIFT'), recipientCaps: DT('EMPFÄNGER'), detailsCaps: DT('GUTSCHRIFTSDETAILS'),
        intro: DT('Sehr geehrte Damen und Herren, wir schreiben Ihnen folgende Positionen gut:'),
        total: DT('Gutschriftbetrag:'), paymentBox: DT('💳 Gutschrifts- & Erstattungshinweis'), showDelivery: true, isCreditNote: true,
      },
    }; }
    let printLabels = buildPrintLabels().invoice;

    function validGtinDigits(value) {
      if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value)) return false;
      let sum = 0;
      for (let i = value.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) {
        sum += Number(value[i]) * weight;
      }
      return (10 - (sum % 10)) % 10 === Number(value.charAt(value.length - 1));
    }

    function validatePartyIdentifierInput(rawValue, rawScheme) {
      const value = String(rawValue ?? '').trim();
      if (!value) return undefined;
      const scheme = String(rawScheme ?? '').trim();
      if (scheme && scheme !== '0088') {
        throw new Error(T('Unterstütztes Schema: GLN (0088) oder ohne Schema.'));
      }
      if (scheme === '0088' && (value.length !== 13 || !validGtinDigits(value))) {
        throw new Error(T('GLN: 13 Ziffern mit gültiger Prüfziffer erforderlich.'));
      }
      return { value, ...(scheme ? { scheme: '0088' } : {}) };
    }

    function formatPartyIdentifierPlain(id) {
      if (!id?.value) return '';
      return id.scheme === '0088' ? `GLN: ${id.value}` : DT('Kennung: {0}', [id.value]);
    }

    function formatDeliveryLocationPlain(delivery) {
      if (!delivery) return '';
      const parts = [
        delivery.name,
        delivery.street,
        `${delivery.postal_code || ''} ${delivery.city || ''}`.trim(),
        delivery.country && String(delivery.country).toUpperCase() !== 'DE' ? delivery.country : '',
      ].filter(Boolean);
      const base = parts.join(', ');
      if (!delivery.identifier?.value) return base;
      return `${base} (${formatPartyIdentifierPlain(delivery.identifier)})`;
    }

    function onInvoiceClientSelectionChange() {
      const clientId = document.getElementById('inv-client')?.value;
      const client = (currentStore.clients || []).find(c => c.id === clientId);
      const glnInput = document.getElementById('inv-buyer-gln-value');
      const schemeSelect = document.getElementById('inv-buyer-gln-scheme');
      if (glnInput && schemeSelect) {
        glnInput.value = client?.buyer_identifier?.value || '';
        schemeSelect.value = client?.buyer_identifier?.value ? (client.buyer_identifier.scheme || '') : '0088';
      }
      const preset = document.getElementById('inv-delivery-preset');
      if (preset) {
        const opts = (client?.delivery_locations || [])
          .map((loc, idx) => `<option value="${idx}">${esc(loc.name)} – ${esc(loc.city)}${loc.identifier?.value ? ` (GLN: ${esc(loc.identifier.value)})` : ''}</option>`)
          .join('');
        preset.innerHTML = `<option value="">${T('— Keine Lieferfiliale vorausgewählt —')}</option>${opts}`;
      }
    }

    function applyClientDeliveryPreset(indexStr) {
      if (indexStr === '') return;
      const clientId = document.getElementById('inv-client')?.value;
      const client = (currentStore.clients || []).find(c => c.id === clientId);
      const loc = (client?.delivery_locations || [])[Number(indexStr)];
      if (!loc) return;
      document.getElementById('inv-deliv-name').value = loc.name || '';
      document.getElementById('inv-deliv-street').value = loc.street || '';
      document.getElementById('inv-deliv-plz').value = loc.postal_code || '';
      document.getElementById('inv-deliv-city').value = loc.city || '';
      document.getElementById('inv-deliv-country').value = loc.country || 'DE';
      document.getElementById('inv-deliv-gln-value').value = loc.identifier?.value || '';
      document.getElementById('inv-deliv-gln-scheme').value = loc.identifier?.value ? (loc.identifier.scheme || '') : '0088';
    }

    function documentReferenceEntries(inv, client) {
      return [
        client.customer_number ? { label: DT('Kundennummer'), value: client.customer_number } : null,
        inv.preceding_invoice_number ? { label: DT('Bezugsrechnung'), value: inv.preceding_invoice_date ? `${inv.preceding_invoice_number} (${dateLabel(inv.preceding_invoice_date)})` : inv.preceding_invoice_number } : null,
        inv.purchase_order_ref ? { label: DT('Bestellnummer'), value: inv.purchase_order_ref } : null,
        inv.delivery_note_ref ? { label: DT('Lieferschein-Nr.'), value: inv.delivery_note_ref } : null,
        inv.project_ref ? { label: DT('Projekt / Bauvorhaben'), value: inv.project_ref } : null,
        inv.contract_ref ? { label: DT('Vertragsnummer'), value: inv.contract_ref } : null,
        inv.buyer_reference ? { label: DT('Aktenzeichen'), value: inv.buyer_reference } : null,
      ].filter(Boolean);
    }

    function buildPrepaymentsSummaryHtml(inv, styleVariant = 'classic') {
      const preps = Array.isArray(inv?.prepayments) ? inv.prepayments.filter(p => Number(p?.amount) > 0) : [];
      if (!preps.length) return '';
      const totalPrepaid = invoiceTotalPrepaid(inv);
      const duePayable = invoiceDuePayable(inv);
      const rows = preps.map(p => {
        const meta = [dateLabel(p.date), p.invoice_number, p.reference].filter(Boolean).join(' · ');
        return `<div style="display:flex; justify-content:space-between; font-size:8.5pt; color:#64748b; margin-top:4px;"><span>${DT('Abschlag ({0})', [esc(meta)])}</span><span>${formatPdfAmount(-Math.abs(p.amount))}</span></div>`;
      }).join('');
      const dueRow = styleVariant === 'modern'
        ? `<div style="display:flex; justify-content:space-between; align-items:center; background:#0f172a; color:#ffffff; padding:8px 12px; border-radius:6px; margin-top:8px;"><span style="font-size:9.5pt; font-weight:700;">${DT('Noch zu zahlen:')}</span><span style="font-size:12pt; font-weight:800;">${formatPdfAmount(duePayable)}</span></div>`
        : `<div style="display:flex; justify-content:space-between; font-size:11.5pt; font-weight:800; color:#0f172a; border-top:1.5px solid #0f172a; padding-top:5px; margin-top:6px;"><span>${DT('Noch zu zahlen:')}</span><span>${formatPdfAmount(duePayable)}</span></div>`;
      return `
        <div style="margin-top:8px; padding-top:6px; border-top:1px dashed #cbd5e1;">
          ${rows}
          <div style="display:flex; justify-content:space-between; font-size:9pt; font-weight:600; color:#475569; margin-top:6px;">
            <span>${DT('Bereits geleistete Zahlungen / Abschläge:')}</span>
            <span>${formatPdfAmount(-totalPrepaid)}</span>
          </div>
          ${dueRow}
        </div>
      `;
    }

    function getTemplateLogoStyle(template, logoSize) {
      const size = logoSize === 'small' || logoSize === 'large' ? logoSize : 'medium';
      if (template === 'classic') {
        const map = {
          small: 'max-height: 15mm; max-width: 45mm;',
          medium: 'max-height: 22mm; max-width: 60mm;',
          large: 'max-height: 28mm; max-width: 78mm;',
        };
        return `${map[size]} object-fit: contain; display: block;`;
      }
      if (template === 'minimal') {
        const map = {
          small: 'max-height: 44px; max-width: 130px;',
          medium: 'max-height: 64px; max-width: 190px;',
          large: 'max-height: 84px; max-width: 240px;',
        };
        return `${map[size]} object-fit: contain; display: block;`;
      }
      const map = {
        small: 'max-height: 46px; max-width: 135px;',
        medium: 'max-height: 68px; max-width: 190px;',
        large: 'max-height: 88px; max-width: 240px;',
      };
      return `${map[size]} object-fit: contain; display: block;`;
    }

    // ISO 3166-1 alpha-2 codes accepted for clients (same list as ISO_COUNTRY_CODES in src/identifiers.ts).
    const CLIENT_COUNTRY_CODES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
    const COUNTRY_DISPLAY_NAMES = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['de'], { type: 'region' }) : null;
    const countryDisplayCache = {};
    /** Country name in the UI ('ui') or document ('doc') language. */
    function countryNameIn(code, which) {
      const lang = which === 'doc' ? RechlyI18n.documentLanguage : RechlyI18n.uiLanguage;
      if (!lang || lang === 'de') return countryNameDe(code);
      try {
        countryDisplayCache[lang] ??= new Intl.DisplayNames([lang], { type: 'region' });
        return countryDisplayCache[lang].of(code) || code;
      } catch { return countryNameDe(code); }
    }
    const COUNTRY_ALIASES = { deutschland: 'DE', germany: 'DE', deu: 'DE', 'österreich': 'AT', oesterreich: 'AT', austria: 'AT', schweiz: 'CH', switzerland: 'CH', uk: 'GB', 'vereinigtes königreich': 'GB', usa: 'US' };
    function countryNameDe(code) {
      try { return COUNTRY_DISPLAY_NAMES?.of(code) || code; } catch { return code; }
    }
    /** ISO code of a stored client country: missing = DE (legacy clients); '' if it cannot be resolved. */
    function clientCountryCode(raw) {
      const text = String(raw ?? '').trim();
      if (!text) return 'DE';
      const upper = text.toUpperCase();
      if (CLIENT_COUNTRY_CODES.includes(upper)) return upper;
      const lower = text.toLocaleLowerCase('de');
      if (COUNTRY_ALIASES[lower]) return COUNTRY_ALIASES[lower];
      return CLIENT_COUNTRY_CODES.find(code => countryNameDe(code).toLocaleLowerCase('de') === lower) || '';
    }
    /** Country <option>s with German names: Deutschland first, then alphabetical. */
    function clientCountryOptionsHtml(selectedRaw) {
      const selected = clientCountryCode(selectedRaw);
      const raw = String(selectedRaw ?? '').trim();
      const others = CLIENT_COUNTRY_CODES.filter(code => code !== 'DE')
        .map(code => ({ code, name: countryNameIn(code, 'ui') }))
        .sort((a, b) => a.name.localeCompare(b.name, RechlyI18n.uiLanguage || 'de'));
      const option = ({ code, name }) => `<option value="${code}"${code === selected ? ' selected' : ''}>${esc(name)} (${code})</option>`;
      const unknown = !selected ? `<option value="${esc(raw)}" selected>${T('{0} – bitte Land auswählen', [esc(raw)])}</option>` : '';
      return unknown + option({ code: 'DE', name: countryNameIn('DE', 'ui') }) + others.map(option).join('');
    }
    /** Country line of a recipient address: only for non-DE, in capitals (DIN 5008). */
    function formatForeignCountry(country) {
      const raw = String(country ?? '').trim();
      if (!raw) return '';
      const code = clientCountryCode(raw);
      if (code === 'DE') return '';
      return (code ? countryNameIn(code, 'doc') : raw).toLocaleUpperCase(RechlyI18n.documentLanguage || 'de');
    }

    function legalFormTokens(value) {
      return String(value ?? '').toLocaleLowerCase('de').replace(/\./g, ' ').split(/\s+/).filter(Boolean);
    }
    /**
     * Legal form for the letterhead, or '' when the company name already ends with it
     * ("Beispiel GmbH" + "GmbH", "Muster e. K." + "e.K."): case-insensitive, dots ignored.
     */
    function headerLegalForm(comp) {
      const legal = String(comp?.legal_form ?? '').trim();
      const form = legalFormTokens(legal).join('');
      if (!form) return '';
      const nameTokens = legalFormTokens(comp?.name);
      for (let i = 0; i < nameTokens.length; i++) {
        if (nameTokens.slice(i).join('') === form) return '';
      }
      return legal;
    }

    // A paid invoice must not ask for payment again: no due date, no transfer request.
    const BUILTIN_PAYMENT_TERMS = new Set(['Zahlbar innerhalb von 14 Tagen ohne Abzug.', 'Zahlbar innerhalb von 14 Tagen.']);
    function isPaidInvoiceDocument(inv) {
      return activePreviewKind === 'invoice' && inv?.document_type !== 'credit_note' && inv?.status === 'paid';
    }
    function paidStatusEntry(inv) {
      return /^\d{4}-\d{2}-\d{2}$/.test(inv?.paid_at || '')
        ? { label: DT('Bezahlt am'), value: dateLabel(inv.paid_at) }
        : { label: DT('Zahlung'), value: DT('Bezahlt') };
    }
    function paidInvoiceNote(inv, comp) {
      const terms = String(inv?.payment_terms || comp?.payment_terms_default || '').trim();
      return terms && !BUILTIN_PAYMENT_TERMS.has(terms) ? terms : DT('Diese Rechnung wurde bereits bezahlt – vielen Dank.');
    }

    /** Footer contact entries (escaped): e-mail without label (DIN 5008 footer only), phone, fax and website when set. */
    function companyFooterContacts(comp, { includeEmail = false } = {}) {
      const value = key => String(comp?.[key] ?? '').trim();
      return [
        includeEmail && value('email') ? esc(value('email')) : '',
        value('phone') ? DT('Tel. {0}', [esc(value('phone'))]) : '',
        value('fax') ? DT('Fax {0}', [esc(value('fax'))]) : '',
        value('website') ? esc(value('website')) : '',
      ].filter(Boolean);
    }
    /** Optional second bank account (footer only; GiroCode and XML use the primary account). */
    function secondBankAccount(comp) {
      const iban = String(comp?.bank2_iban ?? '').trim();
      if (!iban) return null;
      return { name: String(comp.bank2_name ?? '').trim(), iban, bic: String(comp.bank2_bic ?? '').trim() };
    }
    function secondBankFooterLine(comp) {
      const bank2 = secondBankAccount(comp);
      if (!bank2) return '';
      return DT('Weitere Bankverbindung: {0}', [[bank2.name ? esc(bank2.name) : '', `IBAN: ${esc(bank2.iban)}`, bank2.bic ? `BIC: ${esc(bank2.bic)}` : ''].filter(Boolean).join(' • ')]);
    }
    /**
     * Small "made with Rechly" line as the last row of the footer. Printed
     * documents only (never in the e-invoice XML); on unless the company
     * switched it off in the settings.
     */
    function rechlyCreditLine(comp) {
      if (comp?.show_rechly_credit === false) return '';
      return `<div class="rechly-credit">${DT('Erstellt mit Rechly · rechly.de')}</div>`;
    }
    /** Space the pinned Modern/Minimal footer needs on every page (one footer row + optional rows). */
    function pinnedFooterSpaceMm(comp) {
      const rows = 1 + (companyFooterContacts(comp).length ? 1 : 0) + (secondBankAccount(comp) ? 1 : 0) + (managingDirectors(comp) ? 1 : 0) + (registerDetails(comp).length ? 1 : 0);
      return Math.ceil(12 + rows * 4.5 + rechlyCreditSpaceMm(comp));
    }
    /**
     * Extra footer space the credit line needs (gap + one 6 pt line). The
     * print CSS takes the same 4 mm off the bottom page margin for documents
     * marked with data-rechly-credit, so the content area per page, and with
     * it every page break, stays exactly as without the credit.
     */
    function rechlyCreditSpaceMm(comp) {
      return comp?.show_rechly_credit === false ? 0 : RECHLY_CREDIT_SPACE_MM;
    }
    const RECHLY_CREDIT_SPACE_MM = 4;
    function rechlyCreditAttr(comp) {
      return comp?.show_rechly_credit === false ? '' : ' data-rechly-credit';
    }
    /** Text size of printed documents (Rechnungsdesign): attribute for the CSS in app.css; none for "normal". */
    function docTextSizeAttr(comp) {
      const size = comp?.pdf_font_size;
      return size === 'compact' || size === 'large' ? ` data-doc-text="${size}"` : '';
    }
    /** The small DIN 5008 return-address line above the recipient (window envelopes); on unless switched off. */
    function showReturnAddressLine(comp) {
      return comp?.show_return_address_line !== false;
    }
    /** Managing director(s) for the footer (§ 35a GmbHG); '' when not set. */
    function managingDirectors(comp) {
      return String(comp?.managing_directors ?? '').trim();
    }
    function managingDirectorsLine(comp) {
      const names = managingDirectors(comp);
      return names ? DT('Geschäftsführer: {0}', [esc(names)]) : '';
    }
    /** Register court and number for the footer (§ 35a GmbHG); empty list when not set. */
    function registerDetails(comp) {
      const court = String(comp?.register_court ?? '').trim();
      const number = String(comp?.commercial_register_number ?? '').trim();
      return [court ? DT('Registergericht: {0}', [court]) : '', number ? DT('Registernummer: {0}', [number]) : ''].filter(Boolean);
    }
    /** Lines a text takes in a DIN 5008 footer column (51 mm at 7.5 pt). */
    const CLASSIC_FOOTER_LINE_CHARS = 38;
    const classicFooterLineCount = text => Math.ceil(text.length / CLASSIC_FOOTER_LINE_CHARS);
    /** § 13b UStG invoice or credit note: the recipient owes the VAT (never with § 19, never on offers). */
    function isReverseChargeDocument(inv, comp) {
      return activePreviewKind !== 'offer' && inv?.reverse_charge === true && !comp?.is_small_business;
    }
    /** Why this invoice has 0 % lines; null on offers, with § 13b or § 19 UStG, and without a stored reason. */
    function documentZeroVat(inv, comp) {
      return activePreviewKind === 'offer' ? null : RechlyZeroVat.effectiveZeroVat(inv, comp);
    }
    /** Note under the VAT rows, e.g. "Steuerfreie innergemeinschaftliche Lieferung (…)". */
    function zeroVatNoticeHtml(inv, comp, spacing) {
      const notice = RechlyZeroVat.zeroVatNotice(documentZeroVat(inv, comp));
      if (!notice) return '';
      return `<div class="zero-vat-notice" style="font-size: 8.5pt; color: #334155; ${spacing} font-weight: 600;">${esc(notice.text || DT(notice.key))}</div>`;
    }
    /** Customer's VAT ID for templates that only print it when § 14a UStG asks for it. */
    function requiredBuyerVatId(inv, comp, client) {
      const needed = isReverseChargeDocument(inv, comp) || RechlyZeroVat.needsBuyerVatId(documentZeroVat(inv, comp));
      return needed ? String(client?.vat_id || '').trim() : '';
    }
    const REVERSE_CHARGE_NOTICE = 'Steuerschuldnerschaft des Leistungsempfängers gemäß § 13b UStG.';
    /** Space the pinned DIN 5008 footer needs, so page content never runs underneath it. */
    function classicFooterSpaceMm(lineCount) {
      return Math.max(24, Math.ceil(5 + lineCount * 3.7));
    }

    /** Accent colour of the printed document: the company's own, else the default blue. */
    function docAccent(comp) {
      return RechlyDocStyle.resolveAccentColor(comp);
    }
    /** Title colour: the accent when the company picked one, else the template's own dark text. */
    function docTitleColor(comp, fallback) {
      return RechlyDocStyle.hasCustomAccent(comp) ? docAccent(comp) : fallback;
    }
    /** Closing text after the payment notes ("Mit freundlichen Grüßen"), in the document language. None on credit notes. */
    function closingTextHtml(inv, comp, style) {
      const kind = activePreviewKind === 'offer' ? 'offer' : (inv?.document_type === 'credit_note' ? 'credit_note' : 'invoice');
      const text = docBuiltinText(RechlyDocStyle.resolveClosingText(kind, comp));
      return text ? `<p class="document-closing-text" style="${style}">${formatIntroHtml(text)}</p>` : '';
    }

    /** DIN 5008 letterhead band (company name, legal form, logo); shared by invoices and payment reminders. */
    function classicLetterheadHtml(comp, sellerIdentifier = comp.seller_identifier) {
      const logoStyle = getTemplateLogoStyle('classic', comp.logo_size);
      const sellerIdText = formatPartyIdentifierPlain(sellerIdentifier);
      const letterheadSubline = [esc(headerLegalForm(comp) || (String(comp.legal_form ?? '').trim() ? '' : DT('Unternehmen'))), sellerIdText ? esc(sellerIdText) : ''].filter(Boolean).join(' · ');
      return `                  <!-- DIN 5008 Form B Top Letterhead Band (32mm; +13mm page top = 45mm address window top, same as the screen padding) -->
                  <div class="din5008-letterhead">
                    <div>
                      <div class="template-company-name" style="font-size: 14pt; font-weight: 800; color: #0f172a; line-height: 1.1;">${esc(comp.name || DT('Meine Firma'))}</div>
                      ${letterheadSubline ? `<div class="template-company-subline" style="font-size: 8.5pt; color: #64748b; margin-top: 2px;">${letterheadSubline}</div>` : ''}
                    </div>
                    ${comp.logo_base64 ? `<div class="din5008-logo-box" style="display: flex; align-items: flex-start; justify-content: flex-end;"><img class="template-company-logo" src="${esc(comp.logo_base64)}" alt="${DT('Firmenlogo')}" style="${logoStyle}"></div>` : ''}
                  </div>
`;
    }

    /** Lines of the tallest DIN 5008 footer column, for the space kept free above it. */
    function classicFooterLines(comp) {
      const footerContacts = companyFooterContacts(comp, { includeEmail: true });
      const bank2 = secondBankAccount(comp);
      return Math.max(
        3 + footerContacts.length,
        1 + [comp.vat_id, comp.tax_number, comp.legal_form, managingDirectors(comp)].filter(Boolean).length + registerDetails(comp).reduce((sum, text) => sum + classicFooterLineCount(text), 0),
        4 + (bank2 ? 1 + (bank2.name ? 1 : 0) + (bank2.bic ? 1 : 0) : 0),
      );
    }

    /** DIN 5008 three-column footer pinned to every printed page; shared by invoices and payment reminders. */
    function classicFooterHtml(comp) {
      const footerContacts = companyFooterContacts(comp, { includeEmail: true });
      const bank2 = secondBankAccount(comp);
      return `          <!-- DIN 3-Column GoBD Footer (pinned to page bottom on every printed page) -->
          <div class="print-footer-section din5008-footer">
            <div>
              <b style="color: #334155;">${esc(comp.name || DT('Meine Firma'))}</b><br>
              ${esc(comp.address_line1 || '')}<br>
              ${esc(comp.postal_code || '')} ${esc(comp.city || '')}${footerContacts.length ? '<br>' : ''}
              ${footerContacts.join('<br>')}
            </div>
            <div>
              <b style="color: #334155;">${DT('Steuer- & Unternehmensangaben')}</b><br>
              ${comp.vat_id ? `${DT('USt-IdNr.:')} ${esc(comp.vat_id)}<br>` : ''}
              ${comp.tax_number ? `${DT('Steuernr.:')} ${esc(comp.tax_number)}<br>` : ''}
              ${comp.legal_form ? DT('Rechtsform: {0}', [esc(comp.legal_form)]) : ''}${managingDirectors(comp) ? `${comp.legal_form ? '<br>' : ''}${managingDirectorsLine(comp)}` : ''}${registerDetails(comp).length ? `${comp.legal_form || managingDirectors(comp) ? '<br>' : ''}${registerDetails(comp).map(esc).join('<br>')}` : ''}
            </div>
            <div>
              <b style="color: #334155;">${DT('Bankverbindung')}</b><br>
              ${DT('Bank:')} ${esc(comp.bank_name || '-')}<br>
              IBAN: ${esc(comp.bank_iban || '-')}<br>
              BIC: ${esc(comp.bank_bic || '-')}${bank2 ? `
              <div class="din5008-footer-bank2" style="margin-top: 1mm;">
                ${bank2.name ? `${DT('Bank: {0}', [esc(bank2.name)])}<br>` : ''}
                IBAN: ${esc(bank2.iban)}${bank2.bic ? `<br>
                BIC: ${esc(bank2.bic)}` : ''}
              </div>` : ''}
            </div>
            ${rechlyCreditLine(comp)}
          </div>
`;
    }

    function getClassicInvoiceHtml(inv, comp, client, itemsRows) {
      const returnAddressParts = [
        comp.name || DT('Meine Firma'),
        comp.address_line1 || '',
        `${comp.postal_code || ''} ${comp.city || ''}`.trim(),
      ].filter(Boolean);
      const returnAddressRaw = returnAddressParts.join(' • ');
      const returnAddress = esc(returnAddressRaw);
      const returnAddressCompact = returnAddressRaw.length > 62 ? ' compact' : '';
      const foreignCountry = formatForeignCountry(client.country);
      const introText = resolveDocumentIntroText(activePreviewKind, inv.intro_text, comp);
      const paymentTermsText = esc(docBuiltinText(inv.payment_terms || comp.payment_terms_default || 'Zahlbar innerhalb von 14 Tagen ohne Abzug.'));
      const invNum = esc(inv.invoice_number || '');
      const buyerIdText = formatPartyIdentifierPlain(inv.e_invoice?.buyer_identifier || client.buyer_identifier);
      const deliveryText = formatDeliveryLocationPlain(inv.e_invoice?.delivery);
      const isPaid = isPaidInvoiceDocument(inv);
      const paidEntry = paidStatusEntry(inv);
      return `
        <div class="din5008-document" style="--din5008-footer-space: ${classicFooterSpaceMm(classicFooterLines(comp)) + rechlyCreditSpaceMm(comp)}mm;"${rechlyCreditAttr(comp)}${docTextSizeAttr(comp)}>
          <table class="din5008-page-frame">
            <tbody>
              <tr>
                <td>
${classicLetterheadHtml(comp, inv.e_invoice?.seller_identifier || comp.seller_identifier)}
                  <!-- DIN 5008 Form B Header: Left Address Window (85x45mm @ 25mm left, 45mm top) & Right Info Block (@ 125mm left) -->
                  <div class="din5008-header-row">
                    <div class="din5008-address-zone">
                      ${showReturnAddressLine(comp) ? `<div class="din5008-return-address${returnAddressCompact}" title="${returnAddress}">
                        ${returnAddress}
                      </div>` : '<div class="din5008-return-address-spacer"></div>'}
                      <div style="font-size: 10.5pt; color: #0f172a; line-height: 1.4;">
                        <b>${esc(client.name || DT('Kunde'))}</b><br>
                        ${client.contact_person ? `${esc(client.contact_person)}<br>` : ''}
                        ${esc(client.address_line1 || '')}<br>
                        ${esc(client.postal_code || '')} ${esc(client.city || '')}
                        ${foreignCountry ? `<br>${esc(foreignCountry)}` : ''}
                        ${buyerIdText ? `<br><span style="font-size:8.5pt; color:#64748b;">${esc(buyerIdText)}</span>` : ''}
                        ${client.leitweg_id ? `<br><span style="font-size:8.5pt; color:#64748b;">Leitweg-ID: ${esc(client.leitweg_id)}</span>` : ''}
                      </div>
                    </div>

                    <div class="din5008-info-block">
                      <table class="din5008-info-table" style="width: 100%; font-size: 8.5pt; border-collapse: collapse; table-layout: fixed;">
                        <colgroup><col style="width: 27mm;"><col></colgroup>
                        <tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${printLabels.number}:</td>
                          <td style="font-weight: 700; text-align: right; padding: 2px 0; vertical-align: top; overflow-wrap: anywhere;">${invNum}</td>
                        </tr>
                        <tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${printLabels.date}:</td>
                          <td style="text-align: right; padding: 2px 0; vertical-align: top; overflow-wrap: anywhere;">${esc(dateLabel(inv.issue_date))}</td>
                        </tr>
                        ${printLabels.showDelivery ? `<tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${DT('Liefer-/Leistung:')}</td>
                          <td style="text-align: right; padding: 2px 0; vertical-align: top; overflow-wrap: anywhere;">${esc(formatServicePeriod(inv.delivery_date, inv.delivery_date_until) || dateLabel(inv.issue_date))}</td>
                        </tr>` : ''}
                        ${isPaid ? `<tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${paidEntry.label}:</td>
                          <td style="font-weight: 600; color: #059669; text-align: right; padding: 2px 0; vertical-align: top; overflow-wrap: anywhere;">${esc(paidEntry.value)}</td>
                        </tr>` : `<tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${printLabels.due}:</td>
                          <td style="font-weight: 600; color: #dc2626; text-align: right; padding: 2px 0; vertical-align: top; overflow-wrap: anywhere;">${esc(dateLabel(inv.due_date))}</td>
                        </tr>`}
                        ${client.vat_id ? `
                        <tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${DT('USt-IdNr. Kunde:')}</td>
                          <td style="text-align: right; padding: 2px 0; vertical-align: top; font-size: 8pt; overflow-wrap: anywhere;">${esc(client.vat_id)}</td>
                        </tr>` : ''}
                        ${documentReferenceEntries(inv, client).map(ref => `
                        <tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${ref.label}:</td>
                          <td style="text-align: right; padding: 2px 0; vertical-align: top; font-size: 8pt; overflow-wrap: anywhere;">${esc(ref.value)}</td>
                        </tr>`).join('')}
                      </table>
                    </div>
                  </div>

                  <!-- Document Title -->
                  <div style="margin-bottom: 18px;">
                    <h1 style="font-size: 15pt; font-weight: 800; color: ${docTitleColor(comp, '#0f172a')}; margin: ${introText || deliveryText ? '0 0 6px 0' : '0'};">
                      ${printLabels.title} ${invNum}
                    </h1>
                    ${deliveryText ? `<div style="font-size: 8.5pt; color: #475569; margin: 0 0 ${introText ? '6px' : '0'} 0;"><b>${DT('Lieferort:')}</b> ${esc(deliveryText)}</div>` : ''}
                    ${introText ? `<p class="classic-intro-text" style="font-size: 9.5pt; color: #475569; margin: 0;">${formatIntroHtml(introText)}</p>` : ''}
                  </div>

                  <!-- DIN Positions Table -->
                  <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
                    <thead>
                      <tr style="border-top: 1.5px solid #0f172a; border-bottom: 1.5px solid #0f172a; background: #f8fafc; font-size: 9pt;">
                        <th style="padding: 7px 6px; text-align: center; width: 32px;">${DT('Pos.')}</th>
                        <th style="padding: 7px 6px; text-align: left;">${DT('Bezeichnung / Beschreibung')}</th>
                        <th style="padding: 7px 6px; text-align: right; width: 80px;">${DT('Menge')}</th>
                        <th style="padding: 7px 6px; text-align: right; width: 95px;">${documentPriceHeaders(inv, comp, 'Einzelpreis', 'Gesamt Netto').unit}</th>
                        <th style="padding: 7px 6px; text-align: right; width: 100px;">${documentPriceHeaders(inv, comp, 'Einzelpreis', 'Gesamt Netto').total}</th>
                      </tr>
                    </thead>
                    <tbody style="font-size: 9.5pt;">
                      ${itemsRows}
                    </tbody>
                  </table>

                  <!-- Totals Block -->
                  <div class="din5008-totals-block" style="display: flex; justify-content: flex-end; margin-bottom: 22px;">
                    <div style="width: 280px; border-top: 1px solid #cbd5e1; padding-top: 8px;">
                      <div style="display: flex; justify-content: space-between; font-size: 9.5pt; color: #475569; margin-bottom: 4px;">
                        <span>${DT('Gesamtbetrag (Netto):')}</span>
                        <span style="font-weight: 600;">${formatPdfAmount(inv.subtotal || 0)}</span>
                      </div>
                      ${comp.is_small_business ? `
                      <div style="font-size: 8.5pt; color: #64748b; margin-bottom: 6px; font-style: italic;">
                        ${DT('Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.')}
                      </div>` : isReverseChargeDocument(inv, comp) ? `
                      <div class="reverse-charge-notice" style="font-size: 8.5pt; color: #334155; margin-bottom: 6px; font-weight: 600;">
                        ${DT(REVERSE_CHARGE_NOTICE)}
                      </div>` : `
                      ${vatTotalsEntries(inv, comp).map(row => `<div style="display: flex; justify-content: space-between; font-size: 9.5pt; color: #475569; margin-bottom: 6px;">
                        <span>${row.label}:</span>
                        <span style="font-weight: 600;">${formatPdfAmount(row.amount)}</span>
                      </div>`).join('')}${zeroVatNoticeHtml(inv, comp, 'margin-bottom: 6px;')}`}
                      <div style="display: flex; justify-content: space-between; font-size: 12.5pt; font-weight: 800; color: #0f172a; border-top: 2px solid #0f172a; border-bottom: 2px solid #0f172a; padding: 5px 0; margin-top: 6px;">
                        <span>${printLabels.total}</span>
                        <span>${formatPdfAmount(inv.total_gross || 0)}</span>
                      </div>
                      ${buildPrepaymentsSummaryHtml(inv, 'classic')}
                    </div>
                  </div>

                  <!-- Payment Terms -->
                  <div class="din5008-payment-box" style="margin-bottom: 18px; background: #f8fafc; border-left: 3px solid ${docAccent(comp)}; padding: 10px 12px; font-size: 9pt; color: #334155;">
                    ${printLabels.isCreditNote ? `
                    <b>${DT('Gutschriftshinweis:')}</b> ${paymentTermsText}<br>
                    ${DT('Der Gutschriftbetrag wird Ihrem Kundenkonto gutgeschrieben bzw. erstattet.')}` : isPaid ? `
                    <b>${DT('Zahlungshinweis:')}</b> ${esc(paidInvoiceNote(inv, comp))}${skontoLineHtml(inv)}` : printLabels.showDelivery ? `
                    <b>${DT('Zahlungshinweis:')}</b> ${paymentTermsText}${skontoLineHtml(inv)}<br>
                    ${DT('Bitte überweisen Sie den')} ${invoiceTotalPrepaid(inv) > 0 ? DT('offenen Restbetrag') : DT('Gesamtbetrag')} ${DT('unter Angabe der Rechnungsnummer')} <b>${invNum}</b> ${DT('auf das unten genannte Konto.')}` : `
                    <b>${DT('Gültigkeit:')}</b> ${DT('Dieses Angebot ist gültig bis')} <b>${esc(dateLabel(inv.due_date))}</b>.<br>
                    <b>${DT('Zahlungsbedingungen:')}</b> ${paymentTermsText}`}
                  </div>

                  <div class="print-qr-anchor"></div>${closingTextHtml(inv, comp, 'font-size: 9.5pt; color: #334155; line-height: 1.45; margin: 0 0 18px 0; break-inside: avoid;')}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td><div class="din5008-footer-spacer"></div></td>
              </tr>
            </tfoot>
          </table>

${classicFooterHtml(comp)}        </div>
      `;
    }

    function getModernInvoiceHtml(inv, comp, client, itemsRows) {
      const invNum = esc(inv.invoice_number || '');
      const paymentTermsText = esc(docBuiltinText(inv.payment_terms || comp.payment_terms_default || 'Zahlbar innerhalb von 14 Tagen.'));
      const sellerIdText = formatPartyIdentifierPlain(inv.e_invoice?.seller_identifier || comp.seller_identifier);
      const buyerIdText = formatPartyIdentifierPlain(inv.e_invoice?.buyer_identifier || client.buyer_identifier);
      const deliveryText = formatDeliveryLocationPlain(inv.e_invoice?.delivery);
      const isPaid = isPaidInvoiceDocument(inv);
      const paidEntry = paidStatusEntry(inv);
      return `
        <div class="pinned-footer-document" style="--pinned-footer-space: ${pinnedFooterSpaceMm(comp)}mm; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10pt; line-height: 1.45;"${rechlyCreditAttr(comp)}${docTextSizeAttr(comp)}>
          <table class="pinned-page-frame"><tbody><tr><td>

          <!-- Top Modern Header Banner -->
          <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid ${docAccent(comp)}; padding-bottom: 16px; margin-bottom: 24px;">
            <div style="display: flex; align-items: flex-start; gap: 16px;">
              ${comp.logo_base64 ? `<img class="template-company-logo" src="${esc(comp.logo_base64)}" alt="${DT('Firmenlogo')}" style="${getTemplateLogoStyle('modern', comp.logo_size)}">` : ''}
              <div>
                <div class="template-company-name" style="font-size: 20pt; font-weight: 900; color: #0f172a; letter-spacing: -0.5px; line-height: 1.1;">${esc(comp.name || DT('Meine Firma'))}</div>
                <div class="template-company-subline" style="font-size: 9pt; color: #64748b; margin-top: 2px;">${[esc(headerLegalForm(comp) || (String(comp.legal_form ?? '').trim() ? '' : DT('Business'))), esc(comp.city || ''), sellerIdText ? esc(sellerIdText) : ''].filter(Boolean).join(' • ')}</div>
              </div>
            </div>
            <div style="text-align: right;">
              <div style="display: inline-block; background: ${docAccent(comp)}; color: #ffffff; font-weight: 800; font-size: 11pt; padding: 4px 12px; border-radius: 6px; letter-spacing: 0.5px; margin-bottom: 4px;">
                ${printLabels.titleCaps}
              </div>
              <div style="font-size: 12pt; font-weight: 700; color: #0f172a;">${invNum}</div>
            </div>
          </div>

          <!-- Modern Cards Grid: Recipient Card + Meta Card -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 28px;">
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px;">
              <div style="font-size: 8pt; text-transform: uppercase; font-weight: 700; color: ${docAccent(comp)}; margin-bottom: 6px; letter-spacing: 0.5px;">👤 ${printLabels.recipientCaps}</div>
              <div style="font-size: 11pt; font-weight: 700; color: #0f172a; margin-bottom: 3px;">${esc(client.name || DT('Kunde'))}</div>
              <div style="font-size: 9.5pt; color: #475569; line-height: 1.4;">
                ${client.contact_person ? `${esc(client.contact_person)}<br>` : ''}
                ${esc(client.address_line1 || '')}<br>
                ${esc(client.postal_code || '')} ${esc(client.city || '')}
                ${formatForeignCountry(client.country) ? `<br>${esc(formatForeignCountry(client.country))}` : ''}
                ${requiredBuyerVatId(inv, comp, client) ? `<br><span style="font-size:8pt; color:#64748b;">${DT('USt-IdNr.:')} ${esc(requiredBuyerVatId(inv, comp, client))}</span>` : ''}
                ${buyerIdText ? `<br><span style="font-size:8pt; color:#64748b;">${esc(buyerIdText)}</span>` : ''}
                ${client.leitweg_id ? `<br><span style="font-size:8pt; color:#64748b;">Leitweg-ID: ${esc(client.leitweg_id)}</span>` : ''}
                ${deliveryText ? `<br><span style="font-size:8pt; color:#475569;"><b>${DT('Lieferort:')}</b> ${esc(deliveryText)}</span>` : ''}
              </div>
            </div>

            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px;">
              <div style="font-size: 8pt; text-transform: uppercase; font-weight: 700; color: ${docAccent(comp)}; margin-bottom: 6px; letter-spacing: 0.5px;">📄 ${printLabels.detailsCaps}</div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 9pt;">
                <div>
                  <span style="color: #64748b; font-size: 8pt; display: block;">${printLabels.date}</span>
                  <b>${esc(dateLabel(inv.issue_date))}</b>
                </div>
                ${isPaid ? `<div>
                  <span style="color: #64748b; font-size: 8pt; display: block;">${paidEntry.label}</span>
                  <b style="color: #059669;">${esc(paidEntry.value)}</b>
                </div>` : `<div>
                  <span style="color: #64748b; font-size: 8pt; display: block;">${printLabels.dueShort}</span>
                  <b style="color: #dc2626;">${esc(dateLabel(inv.due_date))}</b>
                </div>`}
                ${printLabels.showDelivery ? `<div>
                  <span style="color: #64748b; font-size: 8pt; display: block;">${DT('Liefer-/Leistung')}</span>
                  <b>${esc(formatServicePeriod(inv.delivery_date, inv.delivery_date_until) || dateLabel(inv.issue_date))}</b>
                </div>` : ''}
                ${documentReferenceEntries(inv, client).map(ref => `
                <div>
                  <span style="color: #64748b; font-size: 8pt; display: block;">${ref.label}</span>
                  <b>${esc(ref.value)}</b>
                </div>`).join('')}
              </div>
            </div>
          </div>

          <!-- Modern Positions Table -->
          <table style="width: 100%; border-collapse: separate; border-spacing: 0; margin-bottom: 24px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0;">
            <thead>
              <tr style="background: #0f172a; color: #ffffff; font-size: 8.5pt;">
                <th style="padding: 10px 12px; text-align: center; width: 35px;">#</th>
                <th style="padding: 10px 12px; text-align: left;">${DT('Bezeichnung & Leistung')}</th>
                <th style="padding: 10px 12px; text-align: right; width: 80px;">${DT('Menge')}</th>
                <th style="padding: 10px 12px; text-align: right; width: 100px;">${documentPriceHeaders(inv, comp, 'Einzelpreis', 'Gesamt').unit}</th>
                <th style="padding: 10px 12px; text-align: right; width: 110px;">${documentPriceHeaders(inv, comp, 'Einzelpreis', 'Gesamt').total}</th>
              </tr>
            </thead>
            <tbody style="font-size: 9.5pt;">
              ${itemsRows}
            </tbody>
          </table>

          <!-- Totals Card -->
          <div style="display: flex; justify-content: flex-end; margin-bottom: 28px;">
            <div style="width: 320px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px;">
              <div style="display: flex; justify-content: space-between; font-size: 9.5pt; color: #475569; margin-bottom: 6px;">
                <span>${DT('Summe Netto:')}</span>
                <span style="font-weight: 600;">${formatPdfAmount(inv.subtotal || 0)}</span>
              </div>
              ${comp.is_small_business ? `
              <div style="font-size: 8pt; color: #64748b; margin-bottom: 6px; font-style: italic;">
                ${DT('§ 19 UStG: Keine Ausweisung von MwSt.')}
              </div>` : isReverseChargeDocument(inv, comp) ? `
              <div class="reverse-charge-notice" style="font-size: 8.5pt; color: #334155; margin-bottom: 8px; font-weight: 600;">
                ${DT(REVERSE_CHARGE_NOTICE)}
              </div>` : `
              ${vatTotalsEntries(inv, comp).map(row => `<div style="display: flex; justify-content: space-between; font-size: 9.5pt; color: #475569; margin-bottom: 8px;">
                <span>${row.label}:</span>
                <span style="font-weight: 600;">${formatPdfAmount(row.amount)}</span>
              </div>`).join('')}${zeroVatNoticeHtml(inv, comp, 'margin-bottom: 8px;')}`}
              <div style="display: flex; justify-content: space-between; align-items: center; background: ${docAccent(comp)}; color: #ffffff; padding: 10px 12px; border-radius: 6px; margin-top: 6px;">
                <span style="font-size: 10pt; font-weight: 700;">${printLabels.isCreditNote ? DT('Gutschriftbetrag (Brutto):') : DT('Gesamtbetrag (Brutto):')}</span>
                <span style="font-size: 13pt; font-weight: 800;">${formatPdfAmount(inv.total_gross || 0)}</span>
              </div>
              ${buildPrepaymentsSummaryHtml(inv, 'modern')}
            </div>
          </div>

          <!-- Payment & Banking Box -->
          <div style="background: ${RechlyDocStyle.accentShade(comp, 8, '#eff6ff')}; border: 1px solid ${RechlyDocStyle.accentShade(comp, 30, '#bfdbfe')}; border-radius: 8px; padding: 14px 16px; margin-bottom: 30px; font-size: 9pt; color: ${RechlyDocStyle.accentShade(comp, 70, '#1e3a8a', '#000000')};">
            <div style="font-weight: 700; margin-bottom: 4px;">${isPaid ? DT('💳 Zahlung & Bankverbindung') : printLabels.paymentBox}</div>
            <div style="margin-bottom: 6px;">${isPaid ? esc(paidInvoiceNote(inv, comp)) : paymentTermsText}${skontoLineHtml(inv)}</div>
            <div style="display: flex; gap: 20px; font-size: 8.5pt; font-family: monospace;">
              <span>IBAN: <b>${esc(comp.bank_iban || '-')}</b></span>
              <span>BIC: <b>${esc(comp.bank_bic || '-')}</b></span>
              <span>${DT('Bank:')} <b>${esc(comp.bank_name || '-')}</b></span>
            </div>
          </div>

          <div class="print-qr-anchor"></div>${closingTextHtml(inv, comp, 'font-size: 9.5pt; color: #334155; line-height: 1.5; margin: 0 0 24px 0; break-inside: avoid;')}
          </td></tr></tbody>
          <tfoot><tr><td><div class="pinned-footer-spacer"></div></td></tr></tfoot>
          </table>

          <!-- Modern Footer (pinned to the page bottom on every printed page, like DIN 5008) -->
          <div class="print-footer-section pinned-footer" style="border-top: 1px solid #e2e8f0; padding-top: 14px; font-size: 8pt; color: #64748b; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;">
            <div><b>${esc(comp.name || DT('Meine Firma'))}</b> • ${esc(comp.address_line1 || '')}, ${esc(comp.postal_code || '')} ${esc(comp.city || '')}</div>
            <div>${DT('USt-IdNr.:')} ${esc(comp.vat_id || comp.tax_number || '-')}</div>
            ${managingDirectors(comp) ? `<div class="footer-directors" style="flex-basis: 100%; margin-top: 3px;">${managingDirectorsLine(comp)}</div>` : ''}${registerDetails(comp).length ? `<div class="footer-register" style="flex-basis: 100%; margin-top: 3px;">${registerDetails(comp).map(esc).join(' • ')}</div>` : ''}${companyFooterContacts(comp).length ? `<div class="footer-contacts" style="flex-basis: 100%; margin-top: 3px;">${companyFooterContacts(comp).join(' • ')}</div>` : ''}
            ${secondBankAccount(comp) ? `<div class="footer-bank2" style="flex-basis: 100%; margin-top: 3px;">${secondBankFooterLine(comp)}</div>` : ''}
            ${rechlyCreditLine(comp)}
          </div>

        </div>
      `;
    }

    function getMinimalInvoiceHtml(inv, comp, client, itemsRows) {
      const invNum = esc(inv.invoice_number || '');
      const paymentTermsText = esc(docBuiltinText(inv.payment_terms || comp.payment_terms_default || 'Zahlbar innerhalb von 14 Tagen.'));
      const sellerIdText = formatPartyIdentifierPlain(inv.e_invoice?.seller_identifier || comp.seller_identifier);
      const buyerIdText = formatPartyIdentifierPlain(inv.e_invoice?.buyer_identifier || client.buyer_identifier);
      const deliveryText = formatDeliveryLocationPlain(inv.e_invoice?.delivery);
      const isPaid = isPaidInvoiceDocument(inv);
      const paidEntry = paidStatusEntry(inv);
      return `
        <div class="pinned-footer-document" style="--pinned-footer-space: ${pinnedFooterSpaceMm(comp)}mm; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10pt; line-height: 1.5; padding: 10px 0;"${rechlyCreditAttr(comp)}${docTextSizeAttr(comp)}>
          <table class="pinned-page-frame"><tbody><tr><td>

          <!-- Minimal Header -->
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 45px;">
            <div>
              ${comp.logo_base64 ? `<div style="margin-bottom: 12px;"><img class="template-company-logo" src="${esc(comp.logo_base64)}" alt="${DT('Firmenlogo')}" style="${getTemplateLogoStyle('minimal', comp.logo_size)}"></div>` : ''}
              <div class="template-company-name" style="font-size: 24pt; font-weight: 300; letter-spacing: -0.5px; color: #0f172a;">${esc(comp.name || DT('Meine Firma'))}</div>
              <div class="template-company-subline" style="font-size: 9pt; color: #94a3b8; font-weight: 400; margin-top: 2px;">${[esc(headerLegalForm(comp)), sellerIdText ? esc(sellerIdText) : ''].filter(Boolean).join(' · ')}</div>
            </div>
            <div style="text-align: right;">
              <div style="font-size: 9pt; text-transform: uppercase; letter-spacing: 1.5px; color: ${docTitleColor(comp, '#94a3b8')}; font-weight: 600;">${printLabels.titleCaps}</div>
              <div style="font-size: 14pt; font-weight: 600; color: #0f172a;">#${invNum}</div>
            </div>
          </div>

          <!-- 4-Column Minimal Metadata Strip -->
          <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; border-top: 1px solid #0f172a; border-bottom: 1px solid #e2e8f0; padding: 14px 0; margin-bottom: 35px; font-size: 9pt;">
            <div>
              <div style="font-size: 7.5pt; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 3px;">${DT('EMPFÄNGER')}</div>
              <div style="font-weight: 600; color: #0f172a;">${esc(client.name || DT('Kunde'))}</div>
              ${client.contact_person ? `<div style="color: #64748b; font-size: 8.5pt;">${esc(client.contact_person)}</div>` : ''}
              <div style="color: #64748b; font-size: 8.5pt;">${esc(client.city || '')}</div>
              ${formatForeignCountry(client.country) ? `<div style="color: #64748b; font-size: 8.5pt;">${esc(formatForeignCountry(client.country))}</div>` : ''}
              ${requiredBuyerVatId(inv, comp, client) ? `<div style="color: #64748b; font-size: 7.5pt;">${DT('USt-IdNr.:')} ${esc(requiredBuyerVatId(inv, comp, client))}</div>` : ''}
              ${buyerIdText ? `<div style="color: #94a3b8; font-size: 7.5pt;">${esc(buyerIdText)}</div>` : ''}
              ${client.leitweg_id ? `<div style="color: #94a3b8; font-size: 7.5pt;">Leitweg-ID: ${esc(client.leitweg_id)}</div>` : ''}
            </div>
            <div>
              <div style="font-size: 7.5pt; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 3px;">${DT('DATUM')}</div>
              <div style="font-weight: 600; color: #0f172a;">${esc(dateLabel(inv.issue_date))}</div>
            </div>
            <div>
              <div style="font-size: 7.5pt; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 3px;">${isPaid ? paidEntry.label.toUpperCase() : printLabels.dueCaps}</div>
              <div style="font-weight: 600; color: #0f172a;">${esc(isPaid ? paidEntry.value : dateLabel(inv.due_date))}</div>
            </div>
            ${printLabels.showDelivery ? `<div>
              <div style="font-size: 7.5pt; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 3px;">${DT('LEISTUNGSZEITRAUM')}</div>
              <div style="font-weight: 600; color: #0f172a;">${esc(formatServicePeriod(inv.delivery_date, inv.delivery_date_until) || dateLabel(inv.issue_date))}</div>
            </div>` : '<div></div>'}
          </div>
          ${documentReferenceEntries(inv, client).length || deliveryText ? `
          <div style="display: flex; flex-wrap: wrap; gap: 16px; margin-top: -22px; margin-bottom: 28px; font-size: 8.5pt; color: #475569;">
            ${deliveryText ? `<span><span style="color:#94a3b8; text-transform:uppercase; font-size:7.5pt; letter-spacing:0.5px;">${DT('Lieferort:')}</span> <b style="color:#0f172a;">${esc(deliveryText)}</b></span>` : ''}
            ${documentReferenceEntries(inv, client).map(ref => `<span><span style="color:#94a3b8; text-transform:uppercase; font-size:7.5pt; letter-spacing:0.5px;">${ref.label}:</span> <b style="color:#0f172a;">${esc(ref.value)}</b></span>`).join('')}
          </div>` : ''}

          <!-- Minimalist Table with no vertical borders -->
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 30px;">
            <thead>
              <tr style="border-bottom: 1px solid #cbd5e1; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">
                <th style="padding: 10px 0; text-align: left; width: 30px;">#</th>
                <th style="padding: 10px 0; text-align: left;">${DT('Position')}</th>
                <th style="padding: 10px 0; text-align: right; width: 70px;">${DT('Menge')}</th>
                <th style="padding: 10px 0; text-align: right; width: 95px;">${documentPriceHeaders(inv, comp, 'Preis', 'Betrag').unit}</th>
                <th style="padding: 10px 0; text-align: right; width: 105px;">${documentPriceHeaders(inv, comp, 'Preis', 'Betrag').total}</th>
              </tr>
            </thead>
            <tbody style="font-size: 9.5pt;">
              ${itemsRows}
            </tbody>
          </table>

          <!-- Minimal Totals -->
          <div style="display: flex; justify-content: flex-end; margin-bottom: 40px;">
            <div style="width: 260px;">
              <div style="display: flex; justify-content: space-between; font-size: 9pt; color: #64748b; padding: 4px 0;">
                <span>${DT('Netto')}</span>
                <span style="color: #0f172a;">${formatPdfAmount(inv.subtotal || 0)}</span>
              </div>
              ${comp.is_small_business ? '' : isReverseChargeDocument(inv, comp) ? `
              <div class="reverse-charge-notice" style="font-size: 8.5pt; color: #334155; padding: 4px 0; font-weight: 600;">${DT(REVERSE_CHARGE_NOTICE)}</div>` : `
              ${vatTotalsEntries(inv, comp).map(row => `<div style="display: flex; justify-content: space-between; font-size: 9pt; color: #64748b; padding: 4px 0;">
                <span>${row.label}</span>
                <span style="color: #0f172a;">${formatPdfAmount(row.amount)}</span>
              </div>`).join('')}${zeroVatNoticeHtml(inv, comp, 'padding: 4px 0;')}`}
              <div style="display: flex; justify-content: space-between; font-size: 14pt; font-weight: 600; color: #0f172a; border-top: 1px solid #0f172a; padding: 10px 0 0 0; margin-top: 6px;">
                <span>${printLabels.isCreditNote ? DT('Gutschrift') : DT('Gesamt')}</span>
                <span>${formatPdfAmount(inv.total_gross || 0)}</span>
              </div>
              ${buildPrepaymentsSummaryHtml(inv, 'minimal')}
            </div>
          </div>

          <!-- Minimal Notes -->
          <div style="margin-bottom: 45px; font-size: 9pt; color: #64748b; line-height: 1.6;">
            ${isPaid ? esc(paidInvoiceNote(inv, comp)) : paymentTermsText}${skontoLineHtml(inv)}<br>
            ${DT('Bank:')} <b>${esc(comp.bank_name || '-')}</b> • IBAN: <b>${esc(comp.bank_iban || '-')}</b> • BIC: <b>${esc(comp.bank_bic || '-')}</b>
          </div>

          <div class="print-qr-anchor"></div>${closingTextHtml(inv, comp, 'font-size: 9pt; color: #475569; line-height: 1.6; margin: 0 0 40px 0; break-inside: avoid;')}
          </td></tr></tbody>
          <tfoot><tr><td><div class="pinned-footer-spacer"></div></td></tr></tfoot>
          </table>

          <!-- Minimal Footer (pinned to the page bottom on every printed page, like DIN 5008) -->
          <div class="print-footer-section pinned-footer" style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 7.5pt; color: #94a3b8; display: flex; justify-content: space-between; flex-wrap: wrap;">
            <span>${esc(comp.name || '')} • ${esc(comp.address_line1 || '')} • ${esc(comp.postal_code || '')} ${esc(comp.city || '')}</span>
            <span>${DT('USt-IdNr.:')} ${esc(comp.vat_id || comp.tax_number || '-')}</span>
            ${managingDirectors(comp) ? `<span class="footer-directors" style="flex-basis: 100%; margin-top: 3px;">${managingDirectorsLine(comp)}</span>` : ''}${registerDetails(comp).length ? `<span class="footer-register" style="flex-basis: 100%; margin-top: 3px;">${registerDetails(comp).map(esc).join(' • ')}</span>` : ''}${companyFooterContacts(comp).length ? `<span class="footer-contacts" style="flex-basis: 100%; margin-top: 3px;">${companyFooterContacts(comp).join(' • ')}</span>` : ''}
            ${secondBankAccount(comp) ? `<span class="footer-bank2" style="flex-basis: 100%; margin-top: 3px;">${secondBankFooterLine(comp)}</span>` : ''}
            ${rechlyCreditLine(comp)}
          </div>

        </div>
      `;
    }

    function previewInvoice(id) {
      previewDocument('invoice', id);
    }

    function previewOffer(id) {
      previewDocument('offer', id);
    }

    /** Units Rechly suggests are stored in German; documents show them in the document language. */
    const BUILTIN_UNITS = new Set(['Stunde', 'Stunden', 'Stück', 'Tag', 'Tage', 'Monat', 'Pauschal']);
    const EN_UNIT_PLURALS = { hour: 'hours', day: 'days', piece: 'pieces', month: 'months' };
    function docUnit(unit, quantity) {
      const value = String(unit ?? '').trim();
      if (!BUILTIN_UNITS.has(value)) return value;
      const translated = DT(value);
      if (RechlyI18n.documentLanguage !== 'en') return translated;
      const lower = translated.toLowerCase();
      return Math.abs(Number(quantity)) !== 1 && EN_UNIT_PLURALS[lower] ? EN_UNIT_PLURALS[lower] : lower;
    }
    /** 'gross' when the document's prices were entered incl. VAT (never for § 19 UStG). */
    function documentPriceMode(inv, comp) {
      return comp?.is_small_business ? 'net' : RechlyPrice.normalizePriceMode(inv?.price_mode);
    }
    /** Line amount as printed: net, or the gross line total for gross price entry. */
    function invoicePositionAmount(item, priceMode = 'net') {
      if (priceMode === 'gross') return RechlyPrice.lineAmounts(item, 'gross').gross;
      return (item.quantity || 0) * (item.price || 0) * (1 - (item.discount_percent || 0) / 100);
    }
    /** Unit price as printed: net, or the gross unit price for gross price entry. */
    function invoicePositionUnitPrice(item, priceMode = 'net') {
      if (priceMode === 'gross') return RechlyPrice.grossUnitPrice(item.price || 0, item.tax_rate_percent ?? 0);
      return item.price || 0;
    }
    /** Price column headers: unit price and line total, marked "brutto" for gross price entry. */
    function documentPriceHeaders(inv, comp, netUnit, netTotal) {
      return documentPriceMode(inv, comp) === 'gross'
        ? { unit: DT('Preis brutto'), total: DT('Gesamt brutto') }
        : { unit: DT(netUnit), total: DT(netTotal) };
    }
    /** Net amount and VAT per rate, computed like validateDocumentItems (sorted by rate). */
    function documentVatGroups(inv, comp) {
      if (comp?.is_small_business) return [];
      if (documentPriceMode(inv, comp) === 'gross') {
        // Gross entry: VAT per rate = gross − net of that rate, as stored.
        const list = RechlyPrice.documentTotals(inv?.items || [], 'gross').groups
          .map(g => ({ rate: g.rate, net: g.net, vat: g.vat }))
          .sort((a, b) => a.rate - b.rate);
        if (list.length === 1) list[0].vat = Number(inv.total_vat) || 0;
        return list;
      }
      const groups = new Map();
      for (const it of inv?.items || []) {
        const rawRate = Number(it.tax_rate_percent ?? 0);
        const rate = Number.isFinite(rawRate) ? rawRate : 0;
        groups.set(rate, pdfRoundCents((groups.get(rate) || 0) + pdfRoundCents(invoicePositionAmount(it))));
      }
      const list = [...groups].sort((a, b) => a[0] - b[0]).map(([rate, net]) => ({ rate, net, vat: pdfRoundCents((net * rate) / 100) }));
      // The stored total is authoritative when there is only one rate.
      if (list.length === 1) list[0].vat = Number(inv.total_vat) || 0;
      return list;
    }
    /** Totals rows: one "Umsatzsteuer 19 %" row per rate. */
    function vatTotalsEntries(inv, comp) {
      const groups = documentVatGroups(inv, comp);
      if (!groups.length) return [{ label: DT('Umsatzsteuer'), amount: Number(inv.total_vat) || 0 }];
      return groups.map(g => ({ label: DT('Umsatzsteuer {0}', [formatPercentLabel(g.rate)]), amount: g.vat }));
    }
    function invoicePositionDescription(item, company, showVatNote = true) {
      const detail = [item.discount_percent ? DT('{0} Rabatt', [formatPercentLabel(item.discount_percent)]) : '', company.is_small_business || !showVatNote ? '' : DT('{0} USt.', [formatPercentLabel(item.tax_rate_percent ?? 0)])].filter(Boolean).join(' · ');
      const period = formatServicePeriod(item.delivery_date, item.delivery_date_until);
      const longText = String(item.long_description || '').replace(/\r\n?/g, '\n').trim();
      const longHtml = longText ? `<div class="item-long-description" style="font-weight: 400; color: #475569; font-size: 0.92em; margin-top: 2px;">${esc(longText).replace(/\n/g, '<br>')}</div>` : '';
      const detailHtml = detail ? `<div style="font-weight: 400;"><small>${detail}</small></div>` : '';
      const periodHtml = period ? `<div style="font-weight: 400;"><small style="color: #64748b;">${DT('Leistungszeitraum: {0}', [esc(period)])}</small></div>` : '';
      return `<b class="item-name">${esc(item.description || '')}</b>${longHtml}${detailHtml}${periodHtml}`;
    }
    let paymentPreviewVersion = 0;
    /**
     * Document HTML in the company's template, exactly as preview, print and PDF show it.
     * Reads the global printLabels and activePreviewKind (set by the caller).
     */
    function buildDocumentTemplateHtml(inv, comp, client) {
      const currentTpl = comp.invoice_template || 'classic';
      // One VAT rate: say it once in the totals. Mixed rates: keep the per-line note.
      const showLineVat = documentVatGroups(inv, comp).length > 1;
      const priceMode = documentPriceMode(inv, comp);

      let templateHtml = '';
      if (currentTpl === 'modern') {
        const modernItems = (inv.items || []).map((it, idx) => `
          <tr style="border-bottom: 1px solid #e2e8f0; ${idx % 2 === 1 ? 'background: #f8fafc;' : ''}">
            <td style="padding: 10px 12px; text-align: center; color: #64748b;">${idx + 1}</td>
            <td style="padding: 10px 12px;">${invoicePositionDescription(it, comp, showLineVat)}</td>
            <td style="padding: 10px 12px; text-align: right;">${formatPdfQuantity(it.quantity)} ${esc(docUnit(it.unit_of_measure, it.quantity))}</td>
            <td style="padding: 10px 12px; text-align: right;">${formatPdfAmount(invoicePositionUnitPrice(it, priceMode))}</td>
            <td style="padding: 10px 12px; text-align: right; font-weight: 600; color: #0f172a;">${formatPdfAmount(invoicePositionAmount(it, priceMode))}</td>
          </tr>
        `).join('');
        templateHtml = getModernInvoiceHtml(inv, comp, client, modernItems);
      } else if (currentTpl === 'minimal') {
        const minimalItems = (inv.items || []).map((it, idx) => `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 12px 0; color: #94a3b8;">${idx + 1}</td>
            <td style="padding: 12px 0; font-weight: 500;">${invoicePositionDescription(it, comp, showLineVat)}</td>
            <td style="padding: 12px 0; text-align: right; color: #64748b;">${formatPdfQuantity(it.quantity)} ${esc(docUnit(it.unit_of_measure, it.quantity))}</td>
            <td style="padding: 12px 0; text-align: right; color: #64748b;">${formatPdfAmount(invoicePositionUnitPrice(it, priceMode))}</td>
            <td style="padding: 12px 0; text-align: right; font-weight: 500;">${formatPdfAmount(invoicePositionAmount(it, priceMode))}</td>
          </tr>
        `).join('');
        templateHtml = getMinimalInvoiceHtml(inv, comp, client, minimalItems);
      } else {
        // default: classic DIN 5008
        const classicItems = (inv.items || []).map((it, idx) => `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 6px; text-align: center; color: #64748b;">${idx + 1}</td>
            <td style="padding: 10px 6px;">${invoicePositionDescription(it, comp, showLineVat)}</td>
            <td style="padding: 10px 6px; text-align: right;">${formatPdfQuantity(it.quantity)} ${esc(docUnit(it.unit_of_measure, it.quantity))}</td>
            <td style="padding: 10px 6px; text-align: right;">${formatPdfAmount(invoicePositionUnitPrice(it, priceMode))}</td>
            <td style="padding: 10px 6px; text-align: right; font-weight: 600;">${formatPdfAmount(invoicePositionAmount(it, priceMode))}</td>
          </tr>
        `).join('');
        templateHtml = getClassicInvoiceHtml(inv, comp, client, classicItems);
      }

      return templateHtml;
    }

    async function previewDocument(kind, id) {
      if (kind === 'dunning') return previewDunningLetter(id, activePreviewNotice);
      const version = ++paymentPreviewVersion;
      activePreviewInvoiceId = id;
      activePreviewKind = kind;
      const PRINT_LABELS = buildPrintLabels();
      printLabels = PRINT_LABELS[kind];
      let inv;
      if (kind === 'offer') {
        const offer = (currentStore.offers || []).find(o => o.id === id);
        // Templates read invoice field names; map the offer onto them.
        inv = offer && { ...offer, invoice_number: offer.offer_number || offer.id, due_date: offer.valid_until, delivery_date: undefined };
      } else {
        inv = (currentStore.invoices || []).find(i => i.id === id);
      }
      if (!inv) return;
      printLabels = kind === 'offer'
        ? PRINT_LABELS.offer
        : (inv.document_type === 'credit_note' ? PRINT_LABELS.credit_note : PRINT_LABELS.invoice);
      const client = (currentStore.clients || []).find(c => c.id === inv.client_id) || { name: DT('Kunde') };
      const comp = currentStore.company || {};
      const currentTpl = comp.invoice_template || 'classic';
      let templateHtml = buildDocumentTemplateHtml(inv, comp, client);

      let paymentNotice = '';
      if (kind === 'invoice' && comp.show_payment_qr && inv.status !== 'paid' && inv.document_type !== 'credit_note' && invoiceDuePayable(inv) >= 0.01) {
        // Clear the previous preview while local QR generation is pending.
        document.getElementById('print-modal').style.display = 'none';
        try {
          const qr = await window.rechly.getInvoicePaymentQr(id);
          if (qr) {
            const payment = `<section class="invoice-payment-qr" style="display:flex;align-items:center;gap:18px;break-inside:avoid;margin:20px 0"><img src="${qr}" width="132" height="132" alt="${DT('GiroCode für die Überweisung')}"><div style="font-size:10pt"><b>${DT('Einfach per Banking-App bezahlen')}</b><p>${DT('GiroCode scannen und Überweisungsdaten prüfen.')}</p></div></section>`;
            if (templateHtml.includes('<div class="print-qr-anchor"></div>')) {
              templateHtml = templateHtml.replace('<div class="print-qr-anchor"></div>', payment);
            } else {
              templateHtml = templateHtml.replace('<div class="print-footer-section"', payment + '<div class="print-footer-section"');
            }
          } else paymentNotice = ('<p class="no-print" role="status">' + T('Kein GiroCode: Bitte Kontoinhaber, IBAN, BIC, Betrag und Rechnungsnummer in den Einstellungen bzw. der Rechnung prüfen.') + '</p>');
        } catch {
          paymentNotice = ('<p class="no-print" role="alert">' + T('Der GiroCode konnte nicht erstellt werden. Schließen Sie die Vorschau und versuchen Sie es erneut.') + '</p>');
        }
      }
      if (version !== paymentPreviewVersion) return;
      const docLang = RechlyI18n.documentLanguage || 'de';
      const sheet = document.getElementById('print-sheet-content');
      sheet.innerHTML = `
        <div class="no-print" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:24px; border-bottom:1px solid #e2e8f0; padding-bottom:16px; flex-wrap:wrap; gap:10px;">
          <div style="display:flex; align-items:center; gap:8px;">
            <button class="btn btn-primary" onclick="window.print()">${icon('printer') + T('Jetzt Drucken (A4)')}</button>
            <button class="btn btn-secondary" onclick="window.rechly.exportPdf('${inv.id}')">${T('Als PDF speichern')}</button>
            ${kind === 'invoice' ? `<button class="btn btn-secondary" onclick="sendInvoiceByEmail('${inv.id}')">${icon('mail') + T('Per E-Mail senden')}</button>` : ''}
            ${kind === 'invoice' ? `<button class="btn btn-secondary" onclick="exportZugferd('${inv.id}')">${icon('paperclip')}ZUGFeRD (PDF)</button>` : ''}
            ${kind === 'invoice' ? `<button class="btn btn-secondary" onclick="exportXRechnung('${inv.id}')">${icon('file') + T('XRechnung (XML)')}</button>` : ''}
            <span class="badge" id="preview-active-company">${T('Aktive Firma:')} ${esc(window.__activeCompanyName || currentStore.company?.name || '')}</span>
          </div>
          
          <div style="display:flex; align-items:center; gap:6px; background:#f1f5f9; padding:4px 8px; border-radius:8px;">
            <span style="font-size:12px; font-weight:600; color:#475569;">${icon('palette') + T('Vorlage:')}</span>
            <button class="btn btn-sm ${currentTpl === 'classic' ? 'btn-primary' : 'btn-secondary'}" onclick="setInvoiceTemplate('classic')">${icon('landmark')}DIN 5008</button>
            <button class="btn btn-sm ${currentTpl === 'modern' ? 'btn-primary' : 'btn-secondary'}" onclick="setInvoiceTemplate('modern')">${icon('layout') + T('Modern')}</button>
            <button class="btn btn-sm ${currentTpl === 'minimal' ? 'btn-primary' : 'btn-secondary'}" onclick="setInvoiceTemplate('minimal')">${icon('sparkles') + T('Minimal')}</button>
          </div>

          <div style="display:flex; align-items:center; gap:6px; background:#f1f5f9; padding:4px 8px; border-radius:8px;" role="group" aria-label="${T('Dokumentsprache')}">
            <span style="font-size:12px; font-weight:600; color:#475569;">${icon('globe') + T('Dokumentsprache:')}</span>
            <button class="btn btn-sm ${docLang === 'de' ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${docLang === 'de'}" onclick="setDocumentLanguage('de')">Deutsch</button>
            <button class="btn btn-sm ${docLang === 'en' ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${docLang === 'en'}" onclick="setDocumentLanguage('en')">English</button>
          </div>

          <button class="btn btn-secondary" onclick="closePrintModal()">${icon('x') + T('Schließen')}</button>
        </div>

        ${kind === 'invoice' ? dunningPreviewNote(inv) : ''}${kind !== 'offer' && isInvoiceLocked(inv) ? `<p class="no-print locked-invoice-note" role="note">${icon('lock')}${T(LOCKED_INVOICE_HINT)}${inv.document_type !== 'credit_note' ? ` <button class="btn btn-secondary btn-sm" onclick="closePrintModal(); createCreditNoteFromInvoice('${inv.id}')">${icon('undo') + T('Gutschrift erstellen')}</button>` : ''}</p>` : ''}
        ${paymentNotice}${templateHtml}
      `;

      document.getElementById('print-modal').style.display = 'flex';
    }

    async function setInvoiceTemplate(tpl) {
      if (!currentStore.company) currentStore.company = {};
      currentStore.company.invoice_template = tpl;
      await window.rechly.saveCompany(currentStore.company);
      showToast(T('Vorlage ausgewählt: {0}', [tpl === 'classic' ? T('DIN 5008 Klassisch') : tpl === 'modern' ? T('Modern') : T('Minimal')]));
      if (activePreviewInvoiceId) {
        previewDocument(activePreviewKind, activePreviewInvoiceId);
      }
    }

    /** Language of printed documents (preview, PDF, ZUGFeRD visual part). XML stays as defined by the standard. */
    async function setDocumentLanguage(lang) {
      const next = lang === 'en' ? 'en' : 'de';
      try {
        if (window.rechly?.setLanguages) await window.rechly.setLanguages({ document: next });
        RechlyI18n.setLanguages({ document: next });
      } catch (err) {
        showToast(err?.message || T('Sprache konnte nicht gespeichert werden.'), 'error');
        return;
      }
      const docSelect = document.getElementById('set-document-language');
      if (docSelect) docSelect.value = next;
      const previewOpen = document.getElementById('print-modal')?.style.display === 'flex';
      if (previewOpen && activePreviewInvoiceId) previewDocument(activePreviewKind, activePreviewInvoiceId);
      else showToast(T('Dokumentsprache gespeichert.'));
    }

    /** Language names are shown in their own language so everyone can find theirs. */
    function languageOptionsHtml(selected) {
      return [['de', 'Deutsch'], ['en', 'English']]
        .map(([code, name]) => `<option value="${code}" ${selected === code ? 'selected' : ''}>${name}</option>`).join('');
    }

    /** Switch the interface language: stored in the app settings, then the window reloads. */
    async function changeUiLanguage(lang) {
      const next = lang === 'en' ? 'en' : 'de';
      if (next === RechlyI18n.uiLanguage) return;
      if (!confirmDiscardSettings()) {
        const select = document.getElementById('set-ui-language');
        if (select) select.value = RechlyI18n.uiLanguage;
        return;
      }
      try {
        await window.rechly.setLanguages({ ui: next });
      } catch (err) {
        showToast(err?.message || T('Sprache konnte nicht gespeichert werden.'), 'error');
        return;
      }
      window.location.reload();
    }

    // ─── Mahnwesen (payment reminders), as on the web ───
    // Up to three letters per overdue invoice: Zahlungserinnerung, 1. Mahnung, 2. Mahnung.
    // They are stored with the invoice (dunning_notices) and printed as DIN 5008 letters.
    const DUNNING_TITLES = { 1: 'Zahlungserinnerung', 2: '1. Mahnung', 3: '2. Mahnung' };
    const DUNNING_BODIES = {
      1: 'sicherlich ist es Ihrer Aufmerksamkeit entgangen, dass die unten aufgeführte Rechnung noch offen ist. Wir bitten Sie, den Betrag innerhalb von 14 Tagen zu begleichen. Sollte sich Ihre Zahlung mit diesem Schreiben überschnitten haben, betrachten Sie diese Erinnerung bitte als gegenstandslos.',
      2: 'trotz unserer Zahlungserinnerung konnten wir bislang keinen Zahlungseingang zur unten aufgeführten Rechnung feststellen. Wir fordern Sie hiermit auf, den offenen Betrag zuzüglich Mahngebühr innerhalb von 10 Tagen zu begleichen.',
      3: 'leider ist die unten aufgeführte Rechnung trotz mehrfacher Aufforderung weiterhin offen. Wir fordern Sie letztmalig auf, den Gesamtbetrag innerhalb von 7 Tagen zu begleichen. Nach Ablauf dieser Frist behalten wir uns rechtliche Schritte sowie die Berechnung von Verzugszinsen gemäß § 288 BGB vor.',
    };
    const DUNNING_DEFAULT_FEES = { 1: 0, 2: 5, 3: 10 };
    let dunningInvoiceId = null;
    let activePreviewNotice = null;

    function dunningLevel(inv) {
      return (inv?.dunning_notices || []).reduce((max, n) => Math.max(max, Number(n.level) || 0), 0);
    }
    function canDun(inv) {
      return Boolean(inv) && isOverdue(inv) && dunningLevel(inv) < 3;
    }
    function dunningDaysOverdue(inv) {
      const due = Date.parse(`${inv?.due_date}T00:00:00Z`);
      const today = Date.parse(`${localToday()}T00:00:00Z`);
      return Number.isNaN(due) ? 0 : Math.max(0, Math.round((today - due) / 86400000));
    }
    /** Small line under the status: the last reminder sent. */
    function dunningStatusLine(inv) {
      const level = dunningLevel(inv);
      return level ? `<span class="cell-sub dunning-level">${icon('mail')}${T(DUNNING_TITLES[level])}</span>` : '';
    }
    /**
     * Row buttons for the invoice list: PDF plus the one next step for this status;
     * everything else sits in the "Mehr" menu (ui/rowMenu.js).
     */
    function invoiceRowActions(inv) {
      const id = inv.id;
      const isCredit = inv.document_type === 'credit_note';
      const status = normalizeInvoiceStatus(inv.status);
      const btn = (label, action, iconName, cls = 'btn-secondary', title = '') =>
        `<button class="btn ${cls} btn-sm"${title ? ` title="${esc(title)}"` : ''} onclick="${action}">${iconName ? icon(iconName) : ''}${esc(label)}</button>`;
      const visible = [btn('PDF', `previewInvoice('${id}')`, 'file')];
      const menu = [];
      const markPaid = { label: T('Als bezahlt'), icon: 'check', action: `setInvoiceStatus('${id}', 'paid')` };
      const creditNote = { label: T('Gutschrift'), icon: 'undo', action: `createCreditNoteFromInvoice('${id}')` };
      let creditShown = false;
      if (status === 'draft') {
        visible.push(btn(T('Bearbeiten'), `editInvoice('${id}')`, 'edit'));
      } else if (!isCredit && canDun(inv)) {
        visible.push(dunningActionButton(inv));
        menu.push(markPaid);
      } else if (!isCredit && status === 'sent') {
        visible.push(btn(T('Als bezahlt'), `setInvoiceStatus('${id}', 'paid')`, 'check'));
      } else if (!isCredit && status === 'paid') {
        visible.push(btn(T('Gutschrift'), `createCreditNoteFromInvoice('${id}')`, 'undo', 'btn-secondary', T('Gutschrift zu dieser Rechnung erstellen')));
        creditShown = true;
      }
      if (status === 'paid') menu.push({ label: T('Zahlungsdatum ändern'), icon: 'calendar', action: `changePaymentDate('${id}')` });
      menu.push({ label: T('Per E-Mail senden'), icon: 'mail', action: `sendInvoiceByEmail('${id}')` });
      menu.push({ label: 'ZUGFeRD (PDF)', icon: 'paperclip', action: `exportZugferd('${id}')` });
      menu.push({ label: T('XRechnung (XML)'), icon: 'code', action: `exportXRechnung('${id}')` });
      if (!isCredit && !creditShown) menu.push(creditNote);
      menu.push({ label: T('Duplizieren'), icon: 'copy', action: `duplicateInvoice('${id}')` });
      if (!isInvoiceLocked(inv)) menu.push({ label: T('Löschen'), icon: 'trash', action: `deleteInvoice('${id}')`, danger: true });
      return visible.join('') + window.RechlyRowMenu.html(menu, T('Weitere Aktionen für {0}', [inv.invoice_number || T('Ohne Nummer')]));
    }

    /** Row buttons for the offer list: PDF plus the next step; the rest in the "Mehr" menu. */
    function offerRowActions(offer) {
      const id = offer.id;
      const converted = offer.status === 'converted';
      const visible = [`<button class="btn btn-secondary btn-sm" onclick="previewOffer('${id}')">${icon('file')}PDF</button>`];
      const menu = [];
      const edit = { label: T('Bearbeiten'), icon: 'edit', action: `editOffer('${id}')` };
      const convert = { label: T('In Rechnung umwandeln'), icon: 'receipt', action: `convertOffer('${id}')` };
      if (!converted && offer.status === 'accepted') {
        visible.push(`<button class="btn btn-primary btn-sm" onclick="${convert.action}">${icon('receipt')}${esc(convert.label)}</button>`);
        menu.push(edit);
      } else if (!converted) {
        visible.push(`<button class="btn btn-secondary btn-sm" onclick="${edit.action}">${icon('edit')}${esc(edit.label)}</button>`);
        menu.push(convert);
      }
      menu.push({ label: T('Löschen'), icon: 'trash', action: `deleteOffer('${id}')`, danger: true });
      return visible.join('') + window.RechlyRowMenu.html(menu, T('Weitere Aktionen für {0}', [offer.offer_number || offer.id]));
    }

    function dunningActionButton(inv) {
      if (!canDun(inv)) return '';
      const next = dunningLevel(inv) + 1;
      return `<button class="btn btn-secondary btn-sm" title="${T('{0} zu dieser Rechnung erstellen', [T(DUNNING_TITLES[next])])}" onclick="openDunningModal('${inv.id}')">${icon('mail')}${T(DUNNING_TITLES[next])}</button>`;
    }

    function openDunningModal(id) {
      const inv = (currentStore.invoices || []).find(i => i.id === id);
      if (!canDun(inv)) {
        showToast(T('Mahnungen gibt es nur für offene, überfällige Rechnungen.'), 'warning');
        return;
      }
      dunningInvoiceId = id;
      const next = dunningLevel(inv) + 1;
      document.getElementById('modal-dunning-title').textContent = T('{0} erstellen', [T(DUNNING_TITLES[next])]);
      document.getElementById('modal-dunning-info').textContent = T('Rechnung {0}, {1} Tage überfällig, offen: {2}. Das Schreiben bekommt eine fortlaufende Nummer. Die Mahngebühr wird zum offenen Betrag addiert, auch im GiroCode.', [inv.invoice_number || '', dunningDaysOverdue(inv), money(invoiceDuePayable(inv))]);
      document.getElementById('modal-dunning-fee').value = String(DUNNING_DEFAULT_FEES[next]).replace('.', ',');
      document.getElementById('modal-dunning-notes').value = '';
      document.getElementById('modal-dunning-save').disabled = false;
      document.getElementById('modal-dunning').style.display = 'flex';
      document.getElementById('modal-dunning-fee').focus();
    }

    async function submitDunningNotice() {
      const id = dunningInvoiceId;
      const feeText = document.getElementById('modal-dunning-fee').value.trim();
      const fee = feeText ? parseDecimalInput(feeText) : 0;
      if (!Number.isFinite(fee) || fee < 0 || fee > 1000) {
        document.getElementById('modal-dunning-fee').focus();
        return showToast(T('Mahngebühr: Bitte einen Betrag von 0 bis {0} € eingeben.', [1000]), 'error');
      }
      const notes = document.getElementById('modal-dunning-notes').value;
      const save = document.getElementById('modal-dunning-save');
      save.disabled = true;
      try {
        const notice = await window.rechly.createDunningNotice(id, { fee, notes });
        currentStore = await window.rechly.getStore();
        closeModal('modal-dunning');
        showToast(T('{0} {1} erstellt.', [T(DUNNING_TITLES[notice.level]), notice.notice_number]));
        if (currentView === 'invoices' || currentView === 'dashboard') showView(currentView);
        await previewDunningLetter(id, notice.notice_number);
      } catch (err) {
        showToast(err?.message || T('Mahnung konnte nicht erstellt werden.'), 'error');
      } finally {
        save.disabled = false;
      }
    }

    /** DIN 5008 letter for one notice, in the document language. */
    function getDunningLetterHtml(inv, notice, comp, client) {
      const letterComp = { ...comp, show_rechly_credit: false };
      const level = Number(notice.level) || 1;
      const title = DT(DUNNING_TITLES[level] || DUNNING_TITLES[1]);
      const open = invoiceDuePayable(inv);
      const fee = Number(notice.fee) || 0;
      const total = pdfRoundCents(open + fee);
      const foreignCountry = formatForeignCountry(client.country);
      const returnAddressRaw = [comp.name || DT('Meine Firma'), comp.address_line1 || '', `${comp.postal_code || ''} ${comp.city || ''}`.trim()].filter(Boolean).join(' • ');
      const info = [
        [DT('Mahnungs-Nr.'), esc(notice.notice_number), true],
        [DT('Datum'), esc(dateLabel(notice.issue_date))],
        ...(client.customer_number ? [[DT('Kundennummer'), esc(client.customer_number)]] : []),
        [DT('Rechnungs-Nr.'), esc(inv.invoice_number || '')],
        [DT('Rechnungsdatum'), esc(dateLabel(inv.issue_date))],
      ];
      const cell = 'padding: 6px; border-bottom: 1px solid #e2e8f0;';
      return `
        <div class="din5008-document dunning-letter" style="--din5008-footer-space: ${classicFooterSpaceMm(classicFooterLines(letterComp))}mm;"${docTextSizeAttr(comp)}>
          <table class="din5008-page-frame">
            <tbody>
              <tr>
                <td>
${classicLetterheadHtml(letterComp)}
                  <div class="din5008-header-row">
                    <div class="din5008-address-zone">
                      ${showReturnAddressLine(comp) ? `<div class="din5008-return-address${returnAddressRaw.length > 62 ? ' compact' : ''}">${esc(returnAddressRaw)}</div>` : '<div class="din5008-return-address-spacer"></div>'}
                      <div style="font-size: 10.5pt; color: #0f172a; line-height: 1.4;">
                        <b>${esc(client.name || DT('Kunde'))}</b><br>
                        ${client.contact_person ? `${esc(client.contact_person)}<br>` : ''}
                        ${esc(client.address_line1 || '')}<br>
                        ${client.address_line2 ? `${esc(client.address_line2)}<br>` : ''}
                        ${esc(client.postal_code || '')} ${esc(client.city || '')}
                        ${foreignCountry ? `<br>${esc(foreignCountry)}` : ''}
                      </div>
                    </div>
                    <div class="din5008-info-block">
                      <table class="din5008-info-table" style="width: 100%; font-size: 8.5pt; border-collapse: collapse; table-layout: fixed;">
                        <colgroup><col style="width: 27mm;"><col></colgroup>
                        ${info.map(([label, value, strong]) => `<tr>
                          <td style="color: #64748b; padding: 2px 4px 2px 0; vertical-align: top;">${label}:</td>
                          <td style="${strong ? 'font-weight: 700; ' : ''}text-align: right; padding: 2px 0; vertical-align: top; overflow-wrap: anywhere;">${value}</td>
                        </tr>`).join('')}
                      </table>
                    </div>
                  </div>

                  <h1 style="font-size: 15pt; font-weight: 800; color: ${docTitleColor(comp, '#0f172a')}; margin: 0 0 14px 0;">${title}</h1>
                  <div style="font-size: 10pt; color: #1e293b; line-height: 1.5;">
                    <p style="margin: 0 0 10px 0;">${DT('Sehr geehrte Damen und Herren,')}</p>
                    <p style="margin: 0 0 14px 0;">${DT(DUNNING_BODIES[level] || DUNNING_BODIES[1])}</p>
                  </div>

                  <table class="dunning-table" style="width: 100%; border-collapse: collapse; font-size: 9.5pt; margin-bottom: 16px; break-inside: avoid;">
                    <thead>
                      <tr style="border-top: 1.5px solid #0f172a; border-bottom: 1.5px solid #0f172a; background: #f8fafc; font-size: 9pt;">
                        <th style="padding: 7px 6px; text-align: left;">${DT('Rechnung')}</th>
                        <th style="padding: 7px 6px; text-align: left;">${DT('Rechnungsdatum')}</th>
                        <th style="padding: 7px 6px; text-align: left;">${DT('Fällig seit')}</th>
                        <th style="padding: 7px 6px; text-align: right;">${DT('Betrag')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style="${cell}">${esc(inv.invoice_number || '')}</td>
                        <td style="${cell}">${esc(dateLabel(inv.issue_date))}</td>
                        <td style="${cell}">${esc(dateLabel(inv.due_date))} (${DT('{0} Tage', [Number(notice.days_overdue) || 0])})</td>
                        <td style="${cell} text-align: right;">${formatPdfAmount(open)}</td>
                      </tr>
                      ${fee > 0 ? `<tr>
                        <td style="${cell}" colspan="3">${DT('Mahngebühr')}</td>
                        <td style="${cell} text-align: right;">${formatPdfAmount(fee)}</td>
                      </tr>` : ''}
                      <tr style="font-weight: 800; font-size: 10.5pt;">
                        <td style="padding: 7px 6px; border-top: 2px solid #0f172a; border-bottom: 2px solid #0f172a;" colspan="3">${DT('Offener Gesamtbetrag')}</td>
                        <td style="padding: 7px 6px; border-top: 2px solid #0f172a; border-bottom: 2px solid #0f172a; text-align: right;">${formatPdfAmount(total)}</td>
                      </tr>
                    </tbody>
                  </table>

                  <div class="din5008-payment-box" style="margin-bottom: 16px; background: #f8fafc; border-left: 3px solid ${docAccent(comp)}; padding: 10px 12px; font-size: 9pt; color: #334155; break-inside: avoid;">
                    ${DT('Bitte überweisen Sie den offenen Gesamtbetrag unter Angabe der Rechnungsnummer')} <b>${esc(inv.invoice_number || '')}</b> ${DT('auf das unten genannte Konto.')}
                  </div>
                  ${notice.notes ? `<p style="font-size: 10pt; color: #1e293b; margin: 0 0 14px 0;">${formatIntroHtml(notice.notes)}</p>` : ''}
                  <div class="print-qr-anchor"></div>
                  <p style="font-size: 10pt; color: #1e293b; margin: 0 0 18px 0; break-inside: avoid;">${DT('Mit freundlichen Grüßen')}<br>${esc(comp.name || '')}</p>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td><div class="din5008-footer-spacer"></div></td>
              </tr>
            </tfoot>
          </table>
${classicFooterHtml(letterComp)}
        </div>
      `;
    }

    async function previewDunningLetter(id, noticeNumber) {
      const version = ++paymentPreviewVersion;
      const inv = (currentStore.invoices || []).find(i => i.id === id);
      const notice = (inv?.dunning_notices || []).find(n => n.notice_number === noticeNumber);
      if (!inv || !notice) {
        showToast(T('Mahnung nicht gefunden.'), 'error');
        return;
      }
      activePreviewInvoiceId = id;
      activePreviewKind = 'dunning';
      activePreviewNotice = noticeNumber;
      const comp = currentStore.company || {};
      const client = (currentStore.clients || []).find(c => c.id === inv.client_id) || {};
      let html = getDunningLetterHtml(inv, notice, comp, client);
      let paymentNotice = '';
      if (comp.show_payment_qr) {
        try {
          const qr = await window.rechly.getInvoicePaymentQr(id, noticeNumber);
          if (qr) html = html.replace('<div class="print-qr-anchor"></div>', `<section class="invoice-payment-qr" style="display:flex;align-items:center;gap:18px;break-inside:avoid;margin:4px 0 18px"><img src="${qr}" width="120" height="120" alt="${DT('GiroCode für die Überweisung')}"><div style="font-size:10pt"><b>${DT('Einfach per Banking-App bezahlen')}</b><p>${DT('GiroCode scannen und Überweisungsdaten prüfen.')}</p></div></section>`);
          else paymentNotice = '<p class="no-print" role="status">' + T('Kein GiroCode: Bitte Kontoinhaber, IBAN, BIC, Betrag und Rechnungsnummer in den Einstellungen bzw. der Rechnung prüfen.') + '</p>';
        } catch {
          paymentNotice = '<p class="no-print" role="alert">' + T('Der GiroCode konnte nicht erstellt werden. Schließen Sie die Vorschau und versuchen Sie es erneut.') + '</p>';
        }
      }
      if (version !== paymentPreviewVersion) return;
      const docLang = RechlyI18n.documentLanguage || 'de';
      document.getElementById('print-sheet-content').innerHTML = `
        <div class="no-print" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:24px; border-bottom:1px solid #e2e8f0; padding-bottom:16px; flex-wrap:wrap; gap:10px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-primary" onclick="window.print()">${icon('printer') + T('Jetzt Drucken (A4)')}</button>
            <button class="btn btn-secondary" onclick="exportDunningPdf('${inv.id}', '${esc(noticeNumber)}')">${T('Als PDF speichern')}</button>
            <button class="btn btn-secondary" onclick="previewInvoice('${inv.id}')">${T('Zur Rechnung {0}', [esc(inv.invoice_number || '')])}</button>
          </div>
          <div style="display:flex; align-items:center; gap:6px; background:#f1f5f9; padding:4px 8px; border-radius:8px;" role="group" aria-label="${T('Dokumentsprache')}">
            <span style="font-size:12px; font-weight:600; color:#475569;">${icon('globe') + T('Dokumentsprache:')}</span>
            <button class="btn btn-sm ${docLang === 'de' ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${docLang === 'de'}" onclick="setDocumentLanguage('de')">Deutsch</button>
            <button class="btn btn-sm ${docLang === 'en' ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${docLang === 'en'}" onclick="setDocumentLanguage('en')">English</button>
          </div>
          <button class="btn btn-secondary" onclick="closePrintModal()">${icon('x') + T('Schließen')}</button>
        </div>
        ${paymentNotice}${html}
      `;
      document.getElementById('print-modal').style.display = 'flex';
    }

    async function exportDunningPdf(id, noticeNumber) {
      try {
        const res = await window.rechly.exportPdf(id, noticeNumber);
        if (res?.success) showToast(T('PDF gespeichert.'));
      } catch (err) {
        showToast(err?.message || T('PDF-Export fehlgeschlagen.'), 'error');
      }
    }

    /** Reminders of an invoice, listed above its preview. */
    function dunningPreviewNote(inv) {
      const notices = inv?.dunning_notices || [];
      if (!notices.length && !canDun(inv)) return '';
      const items = notices.map(n => `<span class="dunning-chip">${T(DUNNING_TITLES[n.level] || DUNNING_TITLES[1])} ${esc(n.notice_number)} · ${esc(dateLabel(n.issue_date))} <button class="btn btn-secondary btn-sm" onclick="previewDunningLetter('${inv.id}', '${esc(n.notice_number)}')">${T('Anzeigen')}</button></span>`).join('');
      return `<div class="no-print dunning-note" role="note"><b>${icon('mail')}${T('Mahnwesen')}</b>${items || `<span>${T('Diese Rechnung ist überfällig ({0} Tage).', [dunningDaysOverdue(inv)])}</span>`}${dunningActionButton(inv)}</div>`;
    }

    function closePrintModal() {
      paymentPreviewVersion++;
      document.getElementById('print-modal').style.display = 'none';
    }

    // ─── View 3: Clients ───
    function clientResultsHtml() {
      const all = currentStore.clients || [];
      const totals = RechlyInsights.clientTotals(currentStore.invoices || [], localToday());
      const figures = id => totals.get(id) || { total: 0, open: 0, overdue: 0, count: 0 };
      const clients = applyListSort('clients',
        all.filter(c => RechlyList.matches([c.name, c.customer_number, c.contact_person, c.city, c.postal_code, c.email, c.leitweg_id, c.vat_id], listState.clients.term)),
        { name: c => c.name || '', city: c => c.city || '', revenue: c => figures(c.id).total, open: c => figures(c.id).open });
      const rows = clients.map(c => {
        const f = figures(c.id);
        return `
        <tr class="row-link" data-open="client:${esc(c.id)}">
          <td><b>${esc(c.name)}</b>${c.customer_number ? `<span class="cell-sub">${T('Kundennummer')}: ${esc(c.customer_number)}</span>` : ''}${c.contact_person ? `<span class="cell-sub">${esc(c.contact_person)}</span>` : ''}</td>
          <td>${esc(c.city || '—')}</td>
          <td class="col-issue">${esc(c.email || '—')}${c.leitweg_id ? `<span class="cell-sub">${T('Leitweg-ID')}: ${esc(c.leitweg_id)}</span>` : ''}</td>
          <td class="numeric">${f.count ? money(f.total) : '—'}${f.count ? `<span class="cell-sub">${invoiceCountText(f.count)}</span>` : ''}</td>
          <td class="numeric ${f.overdue > 0 ? 'overdue-text' : ''}">${f.open > 0 ? money(f.open) : '—'}${f.overdue > 0 ? `<span class="cell-sub">${T('davon überfällig: {0}', [money(f.overdue)])}</span>` : ''}</td>
          <td>
            <div class="row-actions">
              <button class="btn btn-secondary btn-sm" onclick="editClient('${esc(c.id)}')">${icon('edit') + T('Bearbeiten')}</button>
              ${window.RechlyRowMenu.html([
                { label: T('Neue Rechnung'), icon: 'receipt', action: `createInvoiceForClient('${c.id}')` },
                f.count ? { label: T('Rechnungen anzeigen'), icon: 'file', action: `openClientInvoices('${c.id}')` } : null,
                { label: T('Löschen'), icon: 'trash', action: `deleteClient('${c.id}')`, danger: true },
              ], T('Weitere Aktionen für {0}', [c.name || '']))}
            </div>
          </td>
        </tr>`;
      }).join('');
      return `<p class="result-count" role="status">${T('{0} von {1} Kunden', [clients.length, all.length])}</p>
          <div class="table-scroll"><table>
            <thead><tr>${sortTh('clients', 'name', T('Name / Ansprechpartner'))}${sortTh('clients', 'city', T('Ort'))}<th class="col-issue">${T('E-Mail')}</th>${sortTh('clients', 'revenue', T('Umsatz'), 'numeric', 'desc')}${sortTh('clients', 'open', T('Offen'), 'numeric', 'desc')}<th>${T('Aktionen')}</th></tr></thead>
            <tbody>${rows || listEmptyHtml({ view: 'clients', colspan: 6, total: all.length, iconName: 'users', title: T('Noch keine Kunden'), text: T('Legen Sie Ihren ersten Kunden an oder übernehmen Sie Ihre Kunden aus einem anderen Programm.'), action: 'showNewClientModal()', actionLabel: T('+ Neuer Kunde') })}</tbody>
          </table></div>`;
    }
    function renderClientsView(container) {
      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Kunden')}</div>
            <div class="page-subtitle">${T('Verwalten Sie Ihre Geschäftskunden und E-Rechnungs-Empfänger.')}</div>
          </div>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-secondary" onclick="openMigrationWizard('lexoffice')">${icon('refresh') + T('Kunden importieren')}</button>
            <button class="btn btn-primary" onclick="showNewClientModal()">${T('+ Neuer Kunde')}</button>
          </div>
        </div>
        <div class="card">
          <div class="invoice-toolbar list-toolbar">${listSearchHtml('clients', T('Name, Ort oder E-Mail suchen …'))}</div>
          <div id="list-results">${clientResultsHtml()}</div>
        </div>
      `;
    }

    function buildClientDeliveryRowHtml(loc = {}) {
      const scheme = loc.identifier?.value ? (loc.identifier.scheme || '') : '0088';
      return `
        <div class="client-delivery-row" style="border:1px solid #cbd5e1; border-radius:6px; padding:8px; background:#fff;">
          <div class="form-grid" style="gap:6px;">
            <input type="text" class="cd-name" placeholder="${T('Name / Filiale *')}" value="${esc(loc.name || '')}">
            <input type="text" class="cd-street" placeholder="${T('Straße & Nr. *')}" value="${esc(loc.street || '')}">
            <input type="text" class="cd-plz" placeholder="${T('PLZ *')}" value="${esc(loc.postal_code || '')}">
            <input type="text" class="cd-city" placeholder="${T('Ort *')}" value="${esc(loc.city || '')}">
            <input type="text" class="cd-country" placeholder="${T('Land (DE) *')}" maxlength="2" value="${esc(loc.country || 'DE')}">
            <input type="text" class="cd-gln" placeholder="${T('Lieferort-GLN (optional)')}" value="${esc(loc.identifier?.value || '')}">
            <select class="cd-gln-scheme">
              <option value="0088" ${scheme === '0088' ? 'selected' : ''}>${T('GLN (13 Ziffern)')}</option>
              <option value="" ${scheme === '' ? 'selected' : ''}>${T('Ohne Schema')}</option>
            </select>
            <button type="button" class="btn btn-secondary btn-sm" style="color:#ef4444;" onclick="this.closest('.client-delivery-row').remove()">${T('Entfernen')}</button>
          </div>
        </div>
      `;
    }

    function addClientDeliveryRow(loc = {}) {
      const list = document.getElementById('modal-client-delivery-list');
      if (!list) return;
      const wrap = document.createElement('div');
      wrap.innerHTML = buildClientDeliveryRowHtml(loc).trim();
      list.appendChild(wrap.firstElementChild);
    }

    function showNewClientModal() {
      editingClientId = null;
      const title = document.getElementById('modal-client-title');
      if (title) title.textContent = T('Neuen Kunden anlegen');
      document.getElementById('modal-client-name').value = '';
      document.getElementById('modal-client-contact').value = '';
      document.getElementById('modal-client-email').value = '';
      document.getElementById('modal-client-address').value = '';
      document.getElementById('modal-client-plz').value = '';
      document.getElementById('modal-client-city').value = '';
      const countryEl = document.getElementById('modal-client-country');
      if (countryEl) countryEl.innerHTML = clientCountryOptionsHtml('DE');
      document.getElementById('modal-client-vat').value = '';
      document.getElementById('modal-client-leitweg').value = '';
      const numberEl = document.getElementById('modal-client-number');
      numberEl.value = '';
      window.rechly.getNextCustomerNumber()
        .then(next => { if (next && !editingClientId && !numberEl.value) numberEl.value = next; })
        .catch(err => showToast(err?.message || T('Die nächste Kundennummer konnte nicht ermittelt werden.'), 'error'));
      const glnEl = document.getElementById('modal-client-gln-value');
      const schemeEl = document.getElementById('modal-client-gln-scheme');
      const listEl = document.getElementById('modal-client-delivery-list');
      const detEl = document.getElementById('modal-client-einvoice-details');
      if (glnEl) glnEl.value = '';
      if (schemeEl) schemeEl.value = '0088';
      if (listEl) listEl.innerHTML = '';
      if (detEl) detEl.open = false;
      document.getElementById('modal-client').style.display = 'flex';
    }

    function editClient(id) {
      const c = (currentStore.clients || []).find(x => x.id === id);
      if (!c) return;
      editingClientId = id;
      const title = document.getElementById('modal-client-title');
      if (title) title.textContent = T('Kunde bearbeiten');
      document.getElementById('modal-client-name').value = c.name || '';
      document.getElementById('modal-client-contact').value = c.contact_person || '';
      document.getElementById('modal-client-email').value = c.email || '';
      document.getElementById('modal-client-address').value = c.address_line1 || '';
      document.getElementById('modal-client-plz').value = c.postal_code || '';
      document.getElementById('modal-client-city').value = c.city || '';
      const countryEl = document.getElementById('modal-client-country');
      if (countryEl) countryEl.innerHTML = clientCountryOptionsHtml(c.country);
      document.getElementById('modal-client-vat').value = c.vat_id || '';
      document.getElementById('modal-client-leitweg').value = c.leitweg_id || '';
      document.getElementById('modal-client-number').value = c.customer_number || '';
      const glnEl = document.getElementById('modal-client-gln-value');
      const schemeEl = document.getElementById('modal-client-gln-scheme');
      const listEl = document.getElementById('modal-client-delivery-list');
      const detEl = document.getElementById('modal-client-einvoice-details');
      if (glnEl) glnEl.value = c.buyer_identifier?.value || '';
      if (schemeEl) schemeEl.value = c.buyer_identifier?.value ? (c.buyer_identifier.scheme || '') : '0088';
      if (listEl) {
        listEl.innerHTML = '';
        (c.delivery_locations || []).forEach(loc => addClientDeliveryRow(loc));
      }
      if (detEl) detEl.open = Boolean(c.buyer_identifier?.value || c.delivery_locations?.length);
      document.getElementById('modal-client').style.display = 'flex';
    }

    async function submitModalClient() {
      const name = document.getElementById('modal-client-name').value.trim();
      if (!name) return alert(T('Bitte Kundenname angeben.'));
      const contact_person = document.getElementById('modal-client-contact').value.trim();
      const email = document.getElementById('modal-client-email').value.trim();
      const address_line1 = document.getElementById('modal-client-address').value.trim();
      const postal_code = document.getElementById('modal-client-plz').value.trim();
      const city = document.getElementById('modal-client-city').value.trim();
      const country = (document.getElementById('modal-client-country')?.value || 'DE').trim().toUpperCase();
      if (!CLIENT_COUNTRY_CODES.includes(country)) {
        showToast(T('Bitte wählen Sie ein Land aus.'), 'error');
        document.getElementById('modal-client-country')?.focus();
        return;
      }
      const vat_id = document.getElementById('modal-client-vat').value.trim();
      const leitweg_id = document.getElementById('modal-client-leitweg').value.trim();

      let buyer_identifier;
      const delivery_locations = [];
      try {
        const glnVal = document.getElementById('modal-client-gln-value')?.value.trim() || '';
        const glnScheme = document.getElementById('modal-client-gln-scheme')?.value || '';
        buyer_identifier = glnVal ? validatePartyIdentifierInput(glnVal, glnScheme) : null;

        document.querySelectorAll('#modal-client-delivery-list .client-delivery-row').forEach(row => {
          const dName = row.querySelector('.cd-name')?.value.trim() || '';
          const dStreet = row.querySelector('.cd-street')?.value.trim() || '';
          const dPlz = row.querySelector('.cd-plz')?.value.trim() || '';
          const dCity = row.querySelector('.cd-city')?.value.trim() || '';
          const dCountry = (row.querySelector('.cd-country')?.value.trim() || 'DE').toUpperCase();
          const dGln = row.querySelector('.cd-gln')?.value.trim() || '';
          const dScheme = row.querySelector('.cd-gln-scheme')?.value || '';
          if (!dName && !dStreet && !dPlz && !dCity && !dGln) return;
          if (!dName || !dStreet || !dPlz || !dCity || !/^[A-Z]{2}$/.test(dCountry)) {
            throw new Error(T('Lieferort: Name, Straße, PLZ, Ort und zweistelliges Länderkürzel erforderlich.'));
          }
          delivery_locations.push({
            name: dName,
            street: dStreet,
            postal_code: dPlz,
            city: dCity,
            country: dCountry,
            ...(dGln ? { identifier: validatePartyIdentifierInput(dGln, dScheme) } : {}),
          });
        });
      } catch (err) {
        showToast(err?.message || T('Ungültige E-Rechnungsdaten.'), 'error');
        return;
      }

      const clientData = {
        name, contact_person, email, address_line1, postal_code, city, country, vat_id, leitweg_id,
        customer_number: document.getElementById('modal-client-number').value.trim(),
        buyer_identifier,
        delivery_locations,
      };
      try {
        if (editingClientId) {
          await window.rechly.updateClient(editingClientId, clientData);
          showToast(T('Kunde erfolgreich aktualisiert!'));
        } else {
          await window.rechly.createClient(clientData);
          showToast(T('Kunde angelegt!'));
        }
      } catch (err) { showToast(err?.message || T('Kunde konnte nicht gespeichert werden.'), 'error'); return; }
      editingClientId = null;
      currentStore = await window.rechly.getStore();
      updateBadges();
      closeModal('modal-client');
      if (currentView === 'clients') renderClientsView(document.getElementById('content-container'));
      else if (currentView === 'dashboard') renderDashboardView(document.getElementById('content-container'));
    }

    async function deleteClient(id) {
      if ([...(currentStore.invoices || []), ...(currentStore.offers || [])].some(d => d.client_id === id)) {
        showToast(T('Dieser Kunde wird in Rechnungen oder Angeboten verwendet und kann nicht gelöscht werden.'), 'error');
        return;
      }
      if (confirm(T('Kunde löschen?'))) {
        await window.rechly.deleteClient(id);
        currentStore = await window.rechly.getStore();
        updateBadges();
        showToast(T('Kunde gelöscht'));
        renderClientsView(document.getElementById('content-container'));
      }
    }

    // ─── View 4: Products ───
    let selectedProductIds = new Set();

    function visibleProducts() {
      return applyListSort('products',
        (currentStore.products || []).filter(p => RechlyList.matches([p.name, p.description, p.unit_of_measure, money(p.price)], listState.products.term)),
        { name: p => p.name || '', price: p => Number(p.price) || 0, vat: p => Number(p.tax_rate_percent) || 0, unit: p => p.unit_of_measure || '' });
    }
    function productResultsHtml() {
      const all = currentStore.products || [];
      const prods = visibleProducts();
      const allSelected = prods.length > 0 && prods.every(p => selectedProductIds.has(p.id));
      const rows = prods.map(p => `
        <tr class="row-link" data-open="product:${esc(p.id)}">
          <td style="width:36px; text-align:center;">
            <input type="checkbox" class="prod-select-cb" data-id="${esc(p.id)}" aria-label="${T('{0} auswählen', [esc(p.name)])}" ${selectedProductIds.has(p.id) ? 'checked' : ''} onchange="toggleProductSelection('${esc(p.id)}', this.checked)">
          </td>
          <td><b>${esc(p.name)}</b>${p.description ? `<span class="cell-sub">${esc(p.description)}</span>` : ''}</td>
          <td class="numeric">${money(p.price)}</td>
          <td class="numeric">${esc(String(p.tax_rate_percent ?? '').replace('.', ','))} %</td>
          <td>${esc(p.unit_of_measure || '—')}</td>
          <td>
            <div class="row-actions">
              <button class="btn btn-secondary btn-sm" onclick="editProduct('${esc(p.id)}')">${icon('edit') + T('Bearbeiten')}</button>
              ${window.RechlyRowMenu.html([
                { label: T('Duplizieren'), icon: 'copy', action: `duplicateProduct('${p.id}')` },
                { label: T('Löschen'), icon: 'trash', action: `deleteProduct('${p.id}')`, danger: true },
              ], T('Weitere Aktionen für {0}', [p.name || '']))}
            </div>
          </td>
        </tr>
      `).join('');
      return `<p class="result-count" role="status">${T('{0} von {1} Leistungen', [prods.length, all.length])}</p>
          <div class="table-scroll"><table>
            <thead>
              <tr>
                <th style="width:36px; text-align:center;"><input type="checkbox" id="prod-select-all" aria-label="${T('Alle Leistungen auswählen')}" ${allSelected ? 'checked' : ''} onchange="toggleAllProducts(this.checked)"></th>
                ${sortTh('products', 'name', T('Bezeichnung'))}
                ${sortTh('products', 'price', T('Preis'), 'numeric', 'desc')}
                ${sortTh('products', 'vat', T('MwSt'), 'numeric', 'desc')}
                ${sortTh('products', 'unit', T('Einheit'))}
                <th>${T('Aktionen')}</th>
              </tr>
            </thead>
            <tbody>${rows || listEmptyHtml({ view: 'products', colspan: 6, total: all.length, iconName: 'package', title: T('Noch keine Leistungen'), text: T('Hinterlegen Sie Leistungen und Artikel, dann fügen Sie sie mit einem Klick in Rechnungen ein.'), action: 'showNewProductModal()', actionLabel: T('+ Neues Produkt') })}</tbody>
          </table></div>`;
    }
    function renderProductsView(container) {
      const prods = currentStore.products || [];
      const validIds = new Set(prods.map(p => p.id));
      selectedProductIds = new Set([...selectedProductIds].filter(id => validIds.has(id)));

      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Leistungen & Artikel')}</div>
            <div class="page-subtitle">${T('Verwalten Sie Artikel und wiederkehrende Stundensätze.')}</div>
          </div>
          <button class="btn btn-primary" onclick="showNewProductModal()">${T('+ Neues Produkt')}</button>
        </div>
        <div id="products-bulk-bar" class="card" style="display:${selectedProductIds.size > 0 ? 'flex' : 'none'}; justify-content:space-between; align-items:center; gap:12px; padding:12px 16px; margin-bottom:14px; background:#f8fafc;">
          <span id="products-selected-count" style="font-size:13px; font-weight:600; color:#334155;">${T('{0} ausgewählt', [selectedProductIds.size])}</span>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <button class="btn btn-secondary btn-sm" onclick="duplicateSelectedProducts()">${icon('copy') + T('Ausgewählte duplizieren')}</button>
            <button class="btn btn-danger-outline btn-sm" onclick="deleteSelectedProducts()">${T('Ausgewählte löschen')}</button>
            <button class="btn btn-secondary btn-sm" onclick="clearProductSelection()">${T('Auswahl aufheben')}</button>
          </div>
        </div>
        <div class="card">
          <div class="invoice-toolbar list-toolbar">${listSearchHtml('products', T('Bezeichnung oder Beschreibung suchen …'))}</div>
          <div id="list-results">${productResultsHtml()}</div>
        </div>
      `;
      updateProductBulkBar();
    }

    function updateProductBulkBar() {
      const visible = visibleProducts();
      const chosen = visible.filter(p => selectedProductIds.has(p.id)).length;
      const selectAll = document.getElementById('prod-select-all');
      if (selectAll) {
        selectAll.checked = visible.length > 0 && chosen === visible.length;
        selectAll.indeterminate = chosen > 0 && chosen < visible.length;
      }
      const bar = document.getElementById('products-bulk-bar');
      const count = document.getElementById('products-selected-count');
      if (bar) bar.style.display = selectedProductIds.size > 0 ? 'flex' : 'none';
      if (count) count.textContent = T('{0} ausgewählt', [selectedProductIds.size]);
    }

    function toggleProductSelection(id, checked) {
      if (checked) selectedProductIds.add(id);
      else selectedProductIds.delete(id);
      updateProductBulkBar();
    }

    /** The box in the heading selects what the list shows (a search narrows it); clearing clears everything. */
    function toggleAllProducts(checked) {
      if (checked) visibleProducts().forEach(p => selectedProductIds.add(p.id));
      else selectedProductIds = new Set();
      document.querySelectorAll('.prod-select-cb').forEach(cb => { cb.checked = checked; });
      updateProductBulkBar();
    }

    function clearProductSelection() {
      toggleAllProducts(false);
    }

    function productCopyPayload(p) {
      return {
        name: T('{0} (Kopie)', [p.name || T('Leistung')]),
        description: p.description || '',
        price: Number(p.price) || 0,
        unit_of_measure: p.unit_of_measure || T('Stunde'),
        tax_rate_percent: p.tax_rate_percent !== undefined ? Number(p.tax_rate_percent) : 19,
      };
    }

    async function duplicateProduct(id) {
      const source = (currentStore.products || []).find(p => p.id === id);
      if (!source) {
        showToast(T('Leistung nicht gefunden.'), 'error');
        return;
      }
      try {
        await window.rechly.createProduct(productCopyPayload(source));
        currentStore = await window.rechly.getStore();
        updateBadges();
        showToast(T('„{0}“ dupliziert.', [source.name]));
        renderProductsView(document.getElementById('content-container'));
      } catch (err) {
        showToast(err?.message || T('Leistung konnte nicht dupliziert werden.'), 'error');
      }
    }

    async function duplicateSelectedProducts() {
      const selected = (currentStore.products || []).filter(p => selectedProductIds.has(p.id));
      if (!selected.length) return;
      try {
        for (const p of selected) {
          await window.rechly.createProduct(productCopyPayload(p));
        }
        selectedProductIds.clear();
        currentStore = await window.rechly.getStore();
        updateBadges();
        showToast(`${selected.length} ${selected.length === 1 ? T('Leistung') : T('Leistungen')} dupliziert.`);
        renderProductsView(document.getElementById('content-container'));
      } catch (err) {
        showToast(err?.message || T('Leistungen konnten nicht dupliziert werden.'), 'error');
      }
    }

    async function deleteSelectedProducts() {
      const ids = [...selectedProductIds];
      if (!ids.length) return;
      if (!confirm(T('{0} ausgewählte {1} wirklich löschen?', [ids.length, ids.length === 1 ? T('Leistung') : T('Leistungen')]))) return;
      try {
        for (const id of ids) {
          await window.rechly.deleteProduct(id);
        }
        selectedProductIds.clear();
        currentStore = await window.rechly.getStore();
        updateBadges();
        showToast(T('{0} {1} gelöscht.', [ids.length, ids.length === 1 ? T('Leistung') : T('Leistungen')]));
        renderProductsView(document.getElementById('content-container'));
      } catch (err) {
        showToast(err?.message || T('Leistungen konnten nicht gelöscht werden.'), 'error');
      }
    }

    function showNewProductModal() {
      editingProductId = null;
      const title = document.getElementById('modal-product-title');
      if (title) title.textContent = T('Neues Produkt / Dienstleistung');
      document.getElementById('modal-product-name').value = '';
      document.getElementById('modal-product-desc').value = '';
      document.getElementById('modal-product-price').value = '100.00';
      document.getElementById('modal-product-unit').value = T('Stunde');
      setVatSelect('modal-product-vat', 19);
      document.getElementById('modal-product').style.display = 'flex';
    }

    function editProduct(id) {
      const p = (currentStore.products || []).find(x => x.id === id);
      if (!p) return;
      editingProductId = id;
      const title = document.getElementById('modal-product-title');
      if (title) title.textContent = T('Produkt bearbeiten');
      document.getElementById('modal-product-name').value = p.name || '';
      document.getElementById('modal-product-desc').value = p.description || '';
      document.getElementById('modal-product-price').value = p.price !== undefined ? p.price : 0;
      document.getElementById('modal-product-unit').value = p.unit_of_measure || T('Stunde');
      setVatSelect('modal-product-vat', p.tax_rate_percent !== undefined ? p.tax_rate_percent : 19);
      document.getElementById('modal-product').style.display = 'flex';
    }

    async function submitModalProduct() {
      const name = document.getElementById('modal-product-name').value.trim();
      if (!name) return alert(T('Bitte Bezeichnung angeben.'));
      const description = document.getElementById('modal-product-desc').value.trim();
      const price = parseDecimalInput(document.getElementById('modal-product-price').value);
      if (!Number.isFinite(price) || price < 0) return showToast(T('Bitte geben Sie einen gültigen, nicht negativen Preis ein.'), 'error');
      const unit_of_measure = document.getElementById('modal-product-unit').value;
      const tax_rate_percent = readVatSelect('modal-product-vat');
      if (tax_rate_percent === null) return showToast(T('Bitte einen Steuersatz von 0 bis 100 % mit höchstens zwei Nachkommastellen eingeben.'), 'error');

      const productData = { name, description, price, unit_of_measure, tax_rate_percent };
      try {
        if (editingProductId) {
          await window.rechly.updateProduct(editingProductId, productData);
          showToast(T('Produkt erfolgreich aktualisiert!'));
        } else {
          await window.rechly.createProduct(productData);
          showToast(T('Produkt gespeichert!'));
        }
      } catch (err) { showToast(err?.message || T('Produkt konnte nicht gespeichert werden.'), 'error'); return; }
      editingProductId = null;
      currentStore = await window.rechly.getStore();
      updateBadges();
      closeModal('modal-product');
      renderProductsView(document.getElementById('content-container'));
    }

    async function deleteProduct(id) {
      if (confirm(T('Produkt löschen?'))) {
        await window.rechly.deleteProduct(id);
        selectedProductIds.delete(id);
        currentStore = await window.rechly.getStore();
        updateBadges();
        showToast(T('Produkt gelöscht'));
        renderProductsView(document.getElementById('content-container'));
      }
    }

    // ─── View 5: Offers ───
    const OFFER_STATUSES = [
      { value: 'draft', label: T('Entwurf') },
      { value: 'sent', label: T('Versendet') },
      { value: 'accepted', label: T('Angenommen') },
      { value: 'declined', label: T('Abgelehnt') },
    ];

    function offerStatusOptions(status) {
      const current = OFFER_STATUSES.some(s => s.value === status) ? status : 'draft';
      return OFFER_STATUSES.map(s => `<option value="${s.value}" ${s.value === current ? 'selected' : ''}>${s.label}</option>`).join('');
    }

    function offerStatusSelect(offer) {
      if (offer.status === 'converted') return ('<span class="status-pill status-converted">' + T('In Rechnung umgewandelt') + '</span>');
      const current = OFFER_STATUSES.some(s => s.value === offer.status) ? offer.status : 'draft';
      return `<select class="status-pill status-select status-${current}" title="${T('Status ändern')}" onchange="setOfferStatus('${offer.id}', this.value)">${offerStatusOptions(current)}</select>`;
    }

    async function setOfferStatus(id, status) {
      try {
        await window.rechly.updateOffer(id, { status });
        currentStore = await window.rechly.getStore();
        showToast(T('Status geändert: {0}', [OFFER_STATUSES.find(s => s.value === status)?.label || status]));
        showView(currentView);
      } catch (err) { showToast(err?.message || T('Status konnte nicht geändert werden.'), 'error'); }
    }

    function createNewOffer() {
      editingOfferId = null;
      showView('create-offer');
    }

    function editOffer(id) {
      editingOfferId = id;
      showView('create-offer');
    }

    function offerResultsHtml() {
      const all = currentStore.offers || [];
      const clients = currentStore.clients || [];
      const clientName = id => clients.find(c => c.id === id)?.name || T('Unbekannter Kunde');
      const offers = applyListSort('offers',
        all.filter(o => RechlyList.matches([o.offer_number, clientName(o.client_id), money(o.total_gross), o.total_gross, ...(o.items || []).map(it => it.description)], listState.offers.term)),
        { number: o => o.offer_number || '', date: o => o.issue_date || '', valid: o => o.valid_until || '', amount: o => Number(o.total_gross) || 0, status: o => o.status || '' });
      const total = offers.reduce((n, o) => n + (Number(o.total_gross) || 0), 0);
      const rows = offers.map(o => {
        const converted = o.status === 'converted';
        const expired = !converted && o.valid_until && o.valid_until < localToday();
        return `
          <tr class="row-link" data-open="offer:${esc(o.id)}">
            <td><b>${esc(o.offer_number || o.id)}</b><span class="cell-sub">${esc(clientName(o.client_id))}</span></td>
            <td class="col-issue">${dateLabel(o.issue_date)}</td>
            <td style="${expired ? 'color:#dc2626; font-weight:600;' : ''}" title="${expired ? T('Gültigkeit abgelaufen') : ''}">${dateLabel(o.valid_until)}</td>
            <td class="numeric">${money(o.total_gross)}</td>
            <td>${offerStatusSelect(o)}</td>
            <td>
              <div class="row-actions">${offerRowActions(o)}</div>
            </td>
          </tr>
        `;
      }).join('');
      return `<p class="result-count" role="status">${T('{0} von {1} Angeboten', [offers.length, all.length])}${offers.length > 1 ? ` <span class="result-sum">${T('Summe {0}', [money(total)])}</span>` : ''}</p>
            <div class="table-scroll"><table>
              <thead><tr>${sortTh('offers', 'number', T('Angebot / Kunde'))}${sortTh('offers', 'date', T('Datum'), 'col-issue', 'desc')}${sortTh('offers', 'valid', T('Gültig bis'))}${sortTh('offers', 'amount', T('Betrag'), 'numeric', 'desc')}${sortTh('offers', 'status', T('Status'))}<th>${T('Aktionen')}</th></tr></thead>
              <tbody>${rows || listEmptyHtml({ view: 'offers', colspan: 6, total: all.length, iconName: 'file', title: T('Noch keine Angebote'), text: T('Erstellen Sie Ihr erstes Angebot mit Positionen aus Ihren Leistungen & Artikeln.'), action: 'createNewOffer()', actionLabel: T('Neues Angebot erstellen') })}</tbody>
            </table></div>`;
    }
    function renderOffersView(container) {
      const offers = currentStore.offers || [];
      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Angebote & Kostenvoranschläge')}</div>
            <div class="page-subtitle">${T('Angebote erstellen, als PDF versenden und nach Annahme mit einem Klick in eine Rechnung umwandeln.')}</div>
          </div>
          <button class="btn btn-primary" onclick="createNewOffer()">${icon('plus') + T('Neues Angebot')}</button>
        </div>
        <div class="card">
          ${offers.length === 0 ? `
            <div class="empty-state">
              <div class="empty-state-icon">${icon('file')}</div>
              <h3>${T('Noch keine Angebote')}</h3>
              <p>${T('Erstellen Sie Ihr erstes Angebot mit Positionen aus Ihren Leistungen & Artikeln.')}</p>
              <button class="btn btn-primary" onclick="createNewOffer()">${icon('plus') + T('Neues Angebot erstellen')}</button>
            </div>` : `
            <div class="invoice-toolbar list-toolbar">${listSearchHtml('offers', T('Nummer, Kunde oder Betrag suchen …'))}</div>
            <div id="list-results">${offerResultsHtml()}</div>`}
        </div>
      `;
    }

    async function convertOffer(id) {
      const offer = (currentStore.offers || []).find(o => o.id === id);
      if (!confirm(T('Angebot {0} in eine Rechnung umwandeln?', [offer?.offer_number || '']))) return;
      const invoice = await window.rechly.convertOffer(id);
      currentStore = await window.rechly.getStore();
      updateBadges();
      showToast(T('Angebot in Rechnung umgewandelt!'));
      if (invoice?.id) editInvoice(invoice.id);
      else showView('invoices');
    }

    async function deleteOffer(id) {
      if (!confirm(T('Angebot wirklich löschen?'))) return;
      await window.rechly.deleteOffer(id);
      currentStore = await window.rechly.getStore();
      updateBadges();
      showToast(T('Angebot gelöscht'));
      showView('offers');
    }

    // ─── View 6: Expenses ───
    function expenseResultsHtml() {
      const all = currentStore.expenses || [];
      const projectName = id => currentStore.business?.projects.find(p => p.id === id)?.name || T('Projekt');
      const exps = applyListSort('expenses',
        all.filter(e => RechlyList.matches([e.vendor_name, e.description, e.category, e.category ? T(e.category) : '', money(e.amount_gross), e.amount_gross, dateLabel(e.date)], listState.expenses.term)),
        { vendor: e => e.vendor_name || '', category: e => (e.category ? T(e.category) : ''), date: e => e.date || '', amount: e => Number(e.amount_gross) || 0 });
      const total = exps.reduce((n, e) => n + (Number(e.amount_gross) || 0), 0);
      const rows = exps.map(e => `
        <tr class="row-link" data-open="expense:${esc(e.id)}">
          <td><b>${esc(e.vendor_name || '—')}</b>${e.description ? `<span class="cell-sub">${esc(e.description)}</span>` : ''}${e.project_id ? `<span class="cell-sub">${esc(projectName(e.project_id))}</span>` : ''}</td>
          <td>${esc(e.category ? T(e.category) : '—')}</td>
          <td>${dateLabel(e.date)}</td>
          <td class="numeric">${money(e.amount_gross)}</td>
          <td>
            <div class="row-actions">
              <button class="btn btn-secondary btn-sm" onclick="editExpense('${esc(e.id)}')">${icon('edit') + T('Bearbeiten')}</button>
              <button class="btn btn-secondary btn-sm btn-icon" style="color:#ef4444" title="${T('Ausgabe löschen')}" aria-label="${T('Ausgabe löschen')}" onclick="deleteExpense('${esc(e.id)}')">${icon('trash')}</button>
            </div>
          </td>
        </tr>
      `).join('');
      return `<p class="result-count" role="status">${T('{0} von {1} Belegen', [exps.length, all.length])}${exps.length > 1 ? ` <span class="result-sum">${T('Summe {0}', [money(total)])}</span>` : ''}</p>
          <div class="table-scroll"><table>
            <thead><tr>${sortTh('expenses', 'vendor', T('Lieferant / Beschreibung'))}${sortTh('expenses', 'category', T('Kategorie'))}${sortTh('expenses', 'date', T('Datum'), '', 'desc')}${sortTh('expenses', 'amount', T('Betrag'), 'numeric', 'desc')}<th>${T('Aktionen')}</th></tr></thead>
            <tbody>${rows || listEmptyHtml({ view: 'expenses', colspan: 5, total: all.length, iconName: 'card', title: T('Noch keine Ausgaben'), text: T('Erfassen Sie Ihre Belege, dann erscheinen sie in der Steuerauswertung.'), action: 'showNewExpenseModal()', actionLabel: T('+ Beleg erfassen') })}</tbody>
          </table></div>`;
    }
    function renderExpensesView(container) {
      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Ausgaben & Belege')}</div>
            <div class="page-subtitle">${T('Erfassen Sie Belege und Betriebsausgaben für die Steuererklärung.')}</div>
          </div>
          <button class="btn btn-primary" onclick="showNewExpenseModal()">${T('+ Beleg erfassen')}</button>
        </div>
        <div class="card">
          <div class="invoice-toolbar list-toolbar">${listSearchHtml('expenses', T('Lieferant, Kategorie oder Betrag suchen …'))}</div>
          <div id="list-results">${expenseResultsHtml()}</div>
        </div>
      `;
    }

    function setExpenseProject(projectId = '') {
      const select = document.getElementById('modal-exp-project');
      select.innerHTML = ('<option value="">' + T('Keinem Projekt zugeordnet') + '</option>') + (currentStore.business?.projects || []).map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
      select.value = projectId;
    }

    // ─── VAT rate selects (products, expenses) ───
    // Fixed German rates plus "Anderer Satz …" for any rate from 0 to 100 % (e.g. 20 for
    // Austrian VAT), like on the web. A saved rate that is not in the list shows as custom,
    // so opening and saving never changes it.
    function parseCustomVatRate(input) {
      const text = String(input ?? '').trim().replace(/\s*%$/, '').replace(',', '.');
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
      const rate = Number(text);
      return rate >= 0 && rate <= 100 ? rate : null;
    }

    function onVatSelectChange(selectId) {
      const select = document.getElementById(selectId);
      const custom = document.getElementById(selectId + '-custom');
      if (!select || !custom) return;
      const isCustom = select.value === 'custom';
      custom.hidden = !isCustom;
      custom.removeAttribute('aria-invalid');
      if (isCustom) custom.focus();
    }

    function setVatSelect(selectId, rate) {
      const select = document.getElementById(selectId);
      const custom = document.getElementById(selectId + '-custom');
      const value = Number(rate);
      const listed = Array.from(select.options).find(o => o.value !== 'custom' && Number(o.value) === value);
      select.value = listed ? listed.value : 'custom';
      if (custom) {
        custom.value = listed ? '' : String(Number.isFinite(value) ? value : '').replace('.', ',');
        custom.hidden = Boolean(listed);
        custom.removeAttribute('aria-invalid');
      }
    }

    /** The chosen rate, or null (with the field marked) when "Anderer Satz" holds no valid rate. */
    function readVatSelect(selectId) {
      const select = document.getElementById(selectId);
      if (select.value !== 'custom') return Number(select.value);
      const custom = document.getElementById(selectId + '-custom');
      const rate = parseCustomVatRate(custom?.value);
      if (rate === null && custom) {
        custom.setAttribute('aria-invalid', 'true');
        custom.focus();
      }
      return rate;
    }

    function showNewExpenseModal() {
      editingExpenseId = null;
      const title = document.getElementById('modal-expense-title');
      if (title) title.textContent = T('Ausgabe / Beleg erfassen');
      document.getElementById('modal-exp-vendor').value = '';
      document.getElementById('modal-exp-amount').value = '';
      setVatSelect('modal-exp-vat', 19);
      document.getElementById('modal-exp-date').value = localToday();
      document.getElementById('modal-exp-cat').value = 'Software & Hosting';
      setExpenseProject();
      document.getElementById('modal-exp-description').value = '';
      document.getElementById('modal-expense').style.display = 'flex';
    }

    function editExpense(id) {
      const e = (currentStore.expenses || []).find(x => x.id === id);
      if (!e) return;
      editingExpenseId = id;
      const title = document.getElementById('modal-expense-title');
      if (title) title.textContent = T('Beleg bearbeiten');
      document.getElementById('modal-exp-vendor').value = e.vendor_name || '';
      document.getElementById('modal-exp-amount').value = e.amount_gross !== undefined ? e.amount_gross : '';
      setVatSelect('modal-exp-vat', e.vat_rate !== undefined ? e.vat_rate : 19);
      document.getElementById('modal-exp-date').value = e.date || '';
      document.getElementById('modal-exp-cat').value = e.category || 'Sonstiges';
      setExpenseProject(e.project_id || '');
      document.getElementById('modal-exp-description').value = e.description || '';
      document.getElementById('modal-expense').style.display = 'flex';
    }

    async function submitModalExpense() {
      if (savingExpense) return;
      const vendor_name = document.getElementById('modal-exp-vendor').value.trim();
      if (!vendor_name) return alert(T('Bitte Lieferant angeben.'));
      const amount_gross = parseDecimalInput(document.getElementById('modal-exp-amount').value);
      if (!Number.isFinite(amount_gross) || amount_gross < 0) return showToast(T('Bitte einen gültigen Bruttobetrag angeben.'), 'error');
      const vat_rate = readVatSelect('modal-exp-vat');
      if (vat_rate === null) return showToast(T('Bitte einen Steuersatz von 0 bis 100 % mit höchstens zwei Nachkommastellen eingeben.'), 'error');
      const date = document.getElementById('modal-exp-date').value || localToday();
      const category = document.getElementById('modal-exp-cat').value;

      const project_id = document.getElementById('modal-exp-project').value;
      const description = document.getElementById('modal-exp-description').value.trim();
      const expenseData = { vendor_name, amount_gross, vat_rate, date, category, project_id, description };
      savingExpense = true;
      document.getElementById('modal-exp-save').disabled = true;
      try {
        if (editingExpenseId) {
          await window.rechly.updateExpense(editingExpenseId, expenseData);
          showToast(T('Ausgabe erfolgreich aktualisiert!'));
        } else {
          await window.rechly.createExpense(expenseData);
          showToast(T('Ausgabe erfasst!'));
        }
        editingExpenseId = null;
        currentStore = await window.rechly.getStore();
        updateBadges();
        closeModal('modal-expense');
        if (currentView === 'expenses') renderExpensesView(document.getElementById('content-container'));
        else if (currentView === 'dashboard') renderDashboardView(document.getElementById('content-container'));
      } catch (error) { showToast(error.message, 'error'); }
      finally { savingExpense = false; document.getElementById('modal-exp-save').disabled = false; }
    }

    async function deleteExpense(id) {
      await window.rechly.deleteExpense(id);
      currentStore = await window.rechly.getStore();
      updateBadges();
      showToast(T('Ausgabe gelöscht'));
      renderExpensesView(document.getElementById('content-container'));
    }

    // ─── View 7: DATEV Export ───
    // ─── Kleinunternehmer monitor (§ 19 UStG) and tax reports (UStVA, EÜR) ───
    /** Warning before issuing an invoice without VAT that crosses (or follows) the 100.000 € cap; null otherwise. */
    function smallBusinessCrossingWarning(invoice) {
      if (!currentStore.company?.is_small_business || !invoice || invoice.document_type === 'credit_note') return null;
      const check = RechlyTax.checkCrossing({ ...invoice, status: 'sent' }, currentStore.invoices || []);
      if (check.alreadyExceeded) {
        return T('Ihr Umsatz {0} liegt bereits über 100.000 €. Rechnungen ohne Umsatzsteuer sind dann nicht mehr zulässig (§ 19 UStG). Bitte klären Sie das vorher mit Ihrer Steuerberatung.', [check.year]);
      }
      if (check.crosses) {
        return T('Diese Rechnung überschreitet die 100.000-€-Grenze (§ 19 UStG): Ihr Umsatz {0} läge danach bei {1}. Die Kleinunternehmerregelung endet mit dem Umsatz, der die Grenze überschreitet, diese Rechnung ist also bereits umsatzsteuerpflichtig. Bitte klären Sie das vorher mit Ihrer Steuerberatung.', [check.year, money(check.after)]);
      }
      return null;
    }

    /** § 19 UStG card: previous year against 25.000 €, current year against 100.000 €. Empty for other companies. */
    function smallBusinessMonitorHtml() {
      if (!currentStore.company?.is_small_business) return '';
      const monitor = RechlyTax.smallBusinessMonitor(currentStore.invoices || [], localToday());
      const percent = (status) => Math.round(status.ratio * 100);
      const row = (label, status) => `
        <div class="ku-row">
          <div class="ku-row-head"><span>${label}</span><span class="ku-amount">${money(status.amount)} / ${money(status.limit)} (${percent(status)} %)</span></div>
          <div class="ku-bar ku-${status.level}" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, percent(status))}"><div style="width:${Math.min(100, Math.max(0, percent(status)))}%"></div></div>
        </div>`;
      const { currentYear, priorYear, projection } = monitor;
      let warning = null;
      if (currentYear.level === 'exceeded') warning = [T('100.000-€-Grenze überschritten'), T('Die Kleinunternehmerregelung endet mit dem Umsatz, der die Grenze überschritten hat. Ab dort müssen Sie Umsatzsteuer ausweisen. Bitte klären Sie das mit Ihrer Steuerberatung und stellen Sie in den Einstellungen auf Regelbesteuerung um.')];
      else if (priorYear.level === 'exceeded') warning = [T('Vorjahresgrenze von 25.000 € überschritten'), T('Ihr Umsatz im Vorjahr lag über 25.000 €. Damit gilt die Kleinunternehmerregelung in diesem Jahr nicht mehr. Bitte klären Sie das mit Ihrer Steuerberatung.')];
      else if (currentYear.level === 'warn90' || currentYear.level === 'warn80') warning = [currentYear.level === 'warn90' ? T('90 % der 100.000-€-Grenze erreicht') : T('80 % der 100.000-€-Grenze erreicht'), T('Bis zur Grenze bleiben noch {0}. Die 100.000 € sind eine feste Obergrenze: Schon der Umsatz, mit dem Sie sie überschreiten, ist umsatzsteuerpflichtig.', [money(currentYear.remaining)])];
      else if (projection.exceeds) warning = [T('Hochrechnung liegt über 100.000 €'), T('Bei gleichbleibendem Umsatz erreichen Sie zum Jahresende etwa {0}. Planen Sie den Wechsel zur Regelbesteuerung rechtzeitig mit Ihrer Steuerberatung.', [money(projection.yearEnd)])];
      const severe = currentYear.level === 'exceeded' || priorYear.level === 'exceeded';
      return `
        <section class="card ku-card" aria-label="${T('Kleinunternehmer-Grenzen (§ 19 UStG)')}">
          <h2 class="ku-title">${icon('scale')}${T('Kleinunternehmer-Grenzen (§ 19 UStG)')}</h2>
          ${row(T('Umsatz {0} (laufendes Jahr, Grenze 100.000 € netto)', [monitor.year]), currentYear)}
          ${row(T('Umsatz {0} (Vorjahr, Grenze 25.000 € netto)', [monitor.year - 1]), priorYear)}
          <p class="ku-projection">${T('Hochrechnung bis Ende {0}: {1}', [monitor.year, money(projection.yearEnd)])}</p>
          ${warning ? `<div class="ku-alert${severe ? ' severe' : ''}" role="status"><b>${warning[0]}</b><span>${warning[1]}</span></div>` : ''}
          <p class="ku-basis">${icon('info')}${T('Berechnet aus Ihren gestellten Rechnungen und Gutschriften in Rechly nach Rechnungsdatum (ohne Entwürfe). Rechtlich zählt der vereinnahmte Gesamtumsatz nach § 19 Abs. 2 UStG; Umsätze außerhalb von Rechly fehlen hier. Im Gründungsjahr gilt eine Grenze von 25.000 €. Keine Steuerberatung.')}</p>
        </section>`;
    }

    const taxState = { year: null, part: null, basis: 'soll' };
    const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

    function taxPeriodLabel(part, year) {
      if (/^Q[1-4]$/.test(part)) return `${part}/${year}`;
      return `${T(MONTH_NAMES[Number(part) - 1])} ${year}`;
    }

    function setTaxReportOption(key, value) {
      taxState[key] = key === 'year' ? Number(value) : value;
      showView('tax');
    }

    function renderTaxView(container) {
      const company = currentStore.company || {};
      const invoices = currentStore.invoices || [];
      const expenses = currentStore.expenses || [];
      const today = localToday();
      const thisYear = Number(today.slice(0, 4));
      if (!taxState.year) taxState.year = thisYear;
      if (!taxState.part) taxState.part = `Q${Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1}`;
      const years = new Set([thisYear, taxState.year]);
      for (const inv of invoices) { const y = Number(String(inv.issue_date || '').slice(0, 4)); if (y > 1999 && y <= thisYear + 1) years.add(y); }
      for (const exp of expenses) { const y = Number(String(exp.date || '').slice(0, 4)); if (y > 1999 && y <= thisYear + 1) years.add(y); }
      const yearOptions = [...years].sort((a, b) => b - a).map(y => `<option value="${y}" ${y === taxState.year ? 'selected' : ''}>${y}</option>`).join('');
      const partOptions = [
        ...['Q1', 'Q2', 'Q3', 'Q4'].map(q => [q, T('{0}. Quartal', [q[1]])]),
        ...MONTH_NAMES.map((name, i) => [String(i + 1), T(name)]),
      ].map(([value, label]) => `<option value="${value}" ${value === taxState.part ? 'selected' : ''}>${label}</option>`).join('');

      const period = RechlyTax.periodFor(taxState.year, /^Q[1-4]$/.test(taxState.part) ? taxState.part : Number(taxState.part));
      const ustva = RechlyTax.computeUstva(RechlyTax.revenueLines(invoices, company, taxState.basis), expenses, period);
      const euer = RechlyTax.computeEuer(invoices, expenses, company, taxState.year);
      const amountCell = (value, strong) => `<td class="numeric${strong ? ' tax-strong' : ''}">${money(value)}</td>`;
      const ustvaRows = [
        ['81', T('Steuerpflichtige Umsätze 19 % (netto)'), ustva.kz81Net],
        ['', T('Umsatzsteuer 19 %'), ustva.kz81Tax],
        ['86', T('Steuerpflichtige Umsätze 7 % (netto)'), ustva.kz86Net],
        ['', T('Umsatzsteuer 7 %'), ustva.kz86Tax],
        ...(ustva.flatRate24Net !== 0 ? [
          ['–', T('Umsätze Durchschnittssatz § 24 UStG (netto, nur Info)'), ustva.flatRate24Net],
          ['', T('Ausgewiesene Steuer § 24 UStG (verbleibt beim Betrieb)'), ustva.flatRate24Tax],
        ] : []),
        ...(ustva.otherRateNet !== 0 ? [
          ['–', T('Umsätze zu anderen Steuersätzen, z. B. ausländische USt (netto, nicht in der UStVA)'), ustva.otherRateNet],
          ['', T('Ausgewiesene Steuer zu anderen Sätzen (nur Info)'), ustva.otherRateTax],
        ] : []),
        ...(ustva.kz60Net !== 0 ? [['60', T('Umsätze nach § 13b UStG, Leistungsempfänger schuldet die Steuer (netto; Leistungen an EU-Unternehmen: Kz. 21)'), ustva.kz60Net]] : []),
        ...(ustva.taxFreeNet !== 0 ? [['–', T('Steuerfreie Umsätze (netto)'), ustva.taxFreeNet]] : []),
        ['66', T('Vorsteuer aus Ausgaben'), ustva.kz66Vorsteuer],
        ['83', T('Zahllast (+) / Erstattung (−)'), ustva.kz83Zahllast, true],
      ];
      const euerRows = [
        ...euer.incomeByRate.map(row => [T('Einnahmen {0} (netto)', [formatPercentLabel(row.rate)]), row.net]),
        [T('Vereinnahmte Umsatzsteuer'), euer.collectedVat],
        [T('Summe Betriebseinnahmen'), euer.totalIncome, true],
        ...euer.expenseGroups.map(row => [T('Ausgaben: {0}', [esc(T(row.category))]), -row.net]),
        [T('Gezahlte Vorsteuer'), -euer.paidVorsteuer],
        [T('Gewinn / Verlust'), euer.profit, true],
      ];
      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Steuerauswertung')}</div>
            <div class="page-subtitle">${T('Umsatzsteuer-Voranmeldung und EÜR aus Ihren Rechnungen und Ausgaben.')}</div>
          </div>
        </div>
        ${smallBusinessMonitorHtml()}
        <div class="card tax-controls">
          <label>${T('Jahr')} <select id="tax-year" onchange="setTaxReportOption('year', this.value)">${yearOptions}</select></label>
          <label>${T('Zeitraum')} <select id="tax-part" onchange="setTaxReportOption('part', this.value)">${partOptions}</select></label>
          <label>${T('Versteuerung')} <select id="tax-basis" onchange="setTaxReportOption('basis', this.value)">
            <option value="soll" ${taxState.basis === 'soll' ? 'selected' : ''}>${T('Soll (nach Rechnungsdatum)')}</option>
            <option value="ist" ${taxState.basis === 'ist' ? 'selected' : ''}>${T('Ist (nach Zahlungseingang)')}</option>
          </select></label>
        </div>
        <div class="tax-grid">
          <section class="card tax-card" id="tax-ustva">
            <h2>${T('Umsatzsteuer-Voranmeldung {0}', [taxPeriodLabel(taxState.part, taxState.year)])}</h2>
            <p class="tax-basis-note">${taxState.basis === 'ist'
              ? T('Istversteuerung: bezahlte Rechnungen und Gutschriften nach Zahlungsdatum. Ältere Rechnungen ohne gespeichertes Zahlungsdatum zählen mit dem Rechnungsdatum. Vorsteuer nach Belegdatum.')
              : T('Sollversteuerung: gestellte Rechnungen und Gutschriften nach Rechnungsdatum (ohne Entwürfe). Vorsteuer nach Belegdatum.')}</p>
            ${company.is_small_business ? `<p class="tax-basis-note">${T('Kleinunternehmer (§ 19 UStG): Ihre Rechnungen enthalten keine Umsatzsteuer, daher erscheinen hier nur steuerfreie Umsätze.')}</p>` : ''}
            <div class="table-scroll"><table>
              <thead><tr><th style="width:56px;">${T('KZ')}</th><th>${T('Position')}</th><th class="numeric">${T('Betrag')}</th></tr></thead>
              <tbody>${ustvaRows.map(([kz, label, value, strong]) => `<tr><td>${kz}</td><td>${label}</td>${amountCell(value, strong)}</tr>`).join('')}</tbody>
            </table></div>
          </section>
          <section class="card tax-card" id="tax-euer">
            <h2>${T('EÜR {0} (vereinfacht)', [taxState.year])}</h2>
            <p class="tax-basis-note">${T('Einnahmen aus bezahlten Rechnungen nach Zahlungsdatum (ältere ohne Zahlungsdatum: Rechnungsdatum), Ausgaben nach Belegdatum. Abschreibungen, Privatanteile und Vorgänge außerhalb von Rechly fehlen.')}</p>
            <div class="table-scroll"><table>
              <thead><tr><th>${T('Position')}</th><th class="numeric">${T('Betrag')}</th></tr></thead>
              <tbody>${euerRows.map(([label, value, strong]) => `<tr><td>${label}</td>${amountCell(value, strong)}</tr>`).join('')}</tbody>
            </table></div>
          </section>
        </div>
        <div class="card tax-note">
          <b>${T('Werte für ELSTER')}</b>
          <p>${T('Die Kennzahlen (KZ) entsprechen den Feldern der Umsatzsteuer-Voranmeldung in ELSTER. Rechly übermittelt nichts an das Finanzamt. Bitte prüfen Sie die Werte vor der Übernahme, im Zweifel mit Ihrer Steuerberatung. Keine Steuerberatung.')}</p>
          ${invoices.some(inv => RechlySkonto.skontoTaken(inv)) ? `<p>${T('Abgezogenes Skonto mindert Umsatz und Umsatzsteuer im Zeitraum der Zahlung.')}</p>` : ''}
        </div>`;
    }

    function renderDatevView(container) {
      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('DATEV Export (Format 700)')}</div>
            <div class="page-subtitle">${T('1-Klick Steuerberater-Export nach offiziellem DATEV-Standard.')}</div>
          </div>
        </div>
        <div class="card">
          <p style="margin-bottom:16px; color:#475569; font-size:13px; line-height:1.6;">
            ${T('Exportiert alle ausgestellten Rechnungen und Gutschriften (ohne Entwürfe) im offiziellen')} <b>${T('DATEV EXTF Format 700 (Buchungsstapel CSV)')}</b>${T('. Die Datei kann von Steuerkanzleien direkt in')} <i>${T('DATEV Rechnungswesen / Kanzlei-Rechnungswesen')}</i> ${T('eingelesen werden.')}
          </p>
          ${datevSummaryHtml(currentStore.invoices || [])}
          <button class="btn btn-primary" onclick="window.rechly.exportDatev()"${(currentStore.invoices || []).some(i => normalizeInvoiceStatus(i.status) !== 'draft') ? '' : ' disabled'}>${icon('folder') + T('DATEV Buchungsstapel exportieren…')}</button>
        </div>
      `;
    }

    /** What the DATEV export will contain: issued invoices only (drafts are left out), with their issue-date range. */
    function datevSummaryHtml(invoices) {
      const issued = invoices.filter(i => normalizeInvoiceStatus(i.status) !== 'draft');
      const drafts = invoices.length - issued.length;
      const draftNote = drafts
        ? ` <span class="datev-drafts">${icon('alert')}${drafts === 1 ? T('1 Entwurf ist nicht enthalten. Stellen Sie ihn zuerst aus, wenn er in die Buchhaltung gehört.') : T('{0} Entwürfe sind nicht enthalten. Stellen Sie sie zuerst aus, wenn sie in die Buchhaltung gehören.', [drafts])}</span>`
        : '';
      if (!issued.length) {
        const empty = drafts ? T('Noch keine ausgestellten Rechnungen für den Export.') : T('Noch keine Rechnungen für den Export.');
        return `<p class="datev-summary">${empty}${draftNote}</p>`;
      }
      const dates = issued.map(i => String(i.issue_date || '').slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      let range;
      if (issued.length === 1) range = dates.length ? T('1 Rechnung vom {0}', [dateLabel(dates[0])]) : T('1 Rechnung');
      else range = dates.length
        ? T('{0} Rechnungen von {1} bis {2}', [issued.length, dateLabel(dates[0]), dateLabel(dates[dates.length - 1])])
        : T('{0} Rechnungen', [issued.length]);
      return `<p class="datev-summary"><b>${range}</b>${draftNote}</p>`;
    }

    // ─── View 7b: Move to Rechly — Daten-Umzug & Komplett-Import / Backup ───
    let migConfig = null;
    let migState = {
      selectedSource: 'lexoffice',
      csvFiles: [],
      eInvoices: [],
      eInvoiceMode: 'outgoing',
      backupBundle: null,
      skipDuplicates: true,
      parsingFiles: false,
      importing: false,
      activePreviewTab: 'clients',
      openMappings: {},
      preview: {
        clients: [],
        invalidClientRows: [],
        invalidInvoiceRows: [],
        products: [],
        invoices: [],
        expenses: [],
        offersCount: 0,
        hasCompany: false,
        totalItems: 0,
      },
      importResult: null,
    };

    function openMigrationWizard(sourceId = 'lexoffice') {
      migState.selectedSource = sourceId;
      showView('migration');
    }

    async function ensureMigrationConfig() {
      if (!migConfig && window.rechly?.getMigrationConfig) {
        migConfig = await window.rechly.getMigrationConfig();
      }
      return migConfig;
    }

    async function refreshMigrationPreview() {
      if (!window.rechly?.computeMigrationPreview) return;
      migState.preview = await window.rechly.computeMigrationPreview({
        csvFiles: migState.csvFiles.map(c => ({
          entityType: c.entityType,
          rows: c.rows,
          mapping: c.mapping,
        })),
        eInvoices: migState.eInvoices,
        eInvoiceMode: migState.eInvoiceMode,
        backupBundle: migState.backupBundle,
      });
      if (migState.preview.clients.length > 0) migState.activePreviewTab = 'clients';
      else if (migState.preview.products.length > 0) migState.activePreviewTab = 'products';
      else if (migState.preview.invoices.length > 0 || migState.preview.invalidInvoiceRows?.length > 0) migState.activePreviewTab = 'invoices';
      else if (migState.preview.expenses.length > 0) migState.activePreviewTab = 'expenses';
    }

    async function exportFullRechlyBackupJson() {
      if (!window.rechly?.exportRechlyBackupJson) return;
      try {
        const res = await window.rechly.exportRechlyBackupJson();
        if (res.success) {
          showToast(T('Komplett-Backup (.json) wurde gespeichert!'));
        }
      } catch (err) {
        showToast(T('Backup konnte nicht erstellt werden: ') + err.message, 'error');
      }
    }

    async function downloadMigrationSampleCsv(entityType) {
      if (!window.rechly?.downloadSampleCsv) return;
      const res = await window.rechly.downloadSampleCsv(entityType);
      if (res?.success) {
        showToast(T('Muster-CSV ({0}) gespeichert!', [entityType]));
      }
    }

    async function handleMigrationFilesSelected(fileList) {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;
      migState.parsingFiles = true;
      migState.importResult = null;
      renderMigrationView(document.getElementById('content-container'));

      const eInvoicePayloads = [];
      try {
        for (const file of files) {
          const lower = (file.name || '').toLowerCase();
          const buffer = new Uint8Array(await file.arrayBuffer());

          if (lower.endsWith('.json')) {
            const parsed = await window.rechly.parseMigrationJsonBackup({
              fileName: file.name,
              buffer,
            });
            if (parsed?.valid && parsed.bundle) {
              migState.backupBundle = parsed.bundle;
              migState.selectedSource = 'rechly_backup';
              showToast(T('Rechly Backup-Datei „{0}“ geladen.', [file.name]));
            } else {
              showToast(T('JSON-Datei „{0}“ hat kein bekanntes Rechly-Backup-Format.', [file.name]), 'error');
            }
            continue;
          }

          if (lower.endsWith('.xml') || lower.endsWith('.pdf')) {
            eInvoicePayloads.push({ fileName: file.name, buffer });
            continue;
          }

          const parsedCsv = await window.rechly.parseMigrationCsv({
            fileName: file.name,
            buffer,
          });
          if (!parsedCsv || !parsedCsv.rows || parsedCsv.rows.length === 0) {
            showToast(T('Datei „{0}“ enthält keine lesbaren Datenzeilen.', [file.name]), 'error');
            continue;
          }
          migState.csvFiles.push({
            id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            fileName: file.name,
            headers: parsedCsv.headers,
            rows: parsedCsv.rows,
            detectedSource: parsedCsv.detectedSource,
            entityType: parsedCsv.entityType,
            mapping: parsedCsv.mapping,
          });
        }

        if (eInvoicePayloads.length > 0) {
          const data = await window.rechly.parseMigrationEInvoices(eInvoicePayloads);
          if (Array.isArray(data?.invoices) && data.invoices.length > 0) {
            migState.eInvoices.push(...data.invoices);
            migState.selectedSource = 'einvoice';
            showToast(T('{0} E-Rechnung(en) erfolgreich analysiert.', [data.invoices.length]));
          }
          if (Array.isArray(data?.failedFiles) && data.failedFiles.length > 0) {
            for (const fail of data.failedFiles) {
              showToast(`${fail.fileName}: ${fail.reason}`, 'error');
            }
          }
        }

        await refreshMigrationPreview();
      } catch (err) {
        showToast(T('Datei konnte nicht verarbeitet werden: ') + err.message, 'error');
      } finally {
        migState.parsingFiles = false;
        renderMigrationView(document.getElementById('content-container'));
      }
    }

    async function changeMigCsvEntityType(entryId, newType) {
      const entry = migState.csvFiles.find(e => e.id === entryId);
      if (!entry) return;
      entry.entityType = newType;
      entry.mapping = await window.rechly.autoMapMigrationColumns(entry.headers, newType);
      await refreshMigrationPreview();
      renderMigrationView(document.getElementById('content-container'));
    }

    async function changeMigColumnMapping(entryId, fieldKey, csvHeader) {
      const entry = migState.csvFiles.find(e => e.id === entryId);
      if (!entry) return;
      if (!csvHeader) delete entry.mapping[fieldKey];
      else entry.mapping[fieldKey] = csvHeader;
      await refreshMigrationPreview();
      renderMigrationView(document.getElementById('content-container'));
    }

    async function removeMigCsvFile(entryId) {
      migState.csvFiles = migState.csvFiles.filter(e => e.id !== entryId);
      await refreshMigrationPreview();
      renderMigrationView(document.getElementById('content-container'));
    }

    async function setMigEInvoiceMode(mode) {
      migState.eInvoiceMode = mode;
      await refreshMigrationPreview();
      renderMigrationView(document.getElementById('content-container'));
    }

    function toggleMigMappingOpen(entryId) {
      migState.openMappings[entryId] = !migState.openMappings[entryId];
      renderMigrationView(document.getElementById('content-container'));
    }

    function resetMigrationWizard() {
      migState.csvFiles = [];
      migState.eInvoices = [];
      migState.backupBundle = null;
      migState.importResult = null;
      migState.preview = {
        clients: [],
        invalidClientRows: [],
        invalidInvoiceRows: [],
        products: [],
        invoices: [],
        expenses: [],
        offersCount: 0,
        hasCompany: false,
        totalItems: 0,
      };
      renderMigrationView(document.getElementById('content-container'));
    }

    async function executeMigrationNow() {
      const p = migState.preview;
      const invalidClients = Array.isArray(p.invalidClientRows) ? p.invalidClientRows : [];
      if (p.totalItems === 0 && invalidClients.length === 0 && !p.hasCompany) {
        showToast(T('Keine Datensätze zum Importieren vorhanden.'), 'error');
        return;
      }
      migState.importing = true;
      renderMigrationView(document.getElementById('content-container'));
      try {
        const clientsPayload = [
          ...p.clients,
          ...invalidClients.map(r => ({ name: '', row_number: r.rowNumber })),
        ];
        const result = await window.rechly.executeMigrationImport({
          skipDuplicates: migState.skipDuplicates,
          company: migState.backupBundle?.company || null,
          clients: clientsPayload,
          products: p.products,
          invoices: p.invoices,
          expenses: p.expenses,
          offers: migState.backupBundle?.offers || [],
        });
        migState.importResult = result;
        currentStore = await window.rechly.getStore();
        updateSidebarCompany();
        updateBadges();
        const totalInserted =
          result.clients.inserted +
          result.products.inserted +
          result.invoices.inserted +
          result.expenses.inserted +
          result.offers.inserted;
        const totalSkipped =
          result.clients.skipped +
          result.products.skipped +
          result.invoices.skipped +
          result.expenses.skipped +
          result.offers.skipped;
        const totalFailed =
          (result.clients.failed || 0) +
          (result.products.failed || 0) +
          (result.invoices.failed || 0) +
          (result.expenses.failed || 0) +
          (result.offers.failed || 0);
        const firstErrors = Array.isArray(result.errors) ? result.errors.slice(0, 3).join('; ') : '';

        if (totalFailed > 0 && totalInserted === 0 && !result.companyUpdated) {
          showToast(
            T('Import fehlgeschlagen: 0 importiert, {0} fehlgeschlagen{1}.', [totalFailed, firstErrors ? ` (${firstErrors})` : '']),
            'error',
          );
        } else if (totalFailed > 0) {
          showToast(
            T('Import teilweise abgeschlossen: {0} importiert, {1} übersprungen, {2} fehlgeschlagen{3}.', [totalInserted, totalSkipped, totalFailed, firstErrors ? ` (${firstErrors})` : '']),
            'error',
          );
        } else if (totalInserted === 0 && !result.companyUpdated && totalSkipped > 0) {
          showToast(T('Keine neuen Datensätze importiert ({0} Duplikate übersprungen).', [totalSkipped]));
        } else {
          showToast(
            T('Umzug abgeschlossen! {0} Datensätze wurden importiert{1}.', [totalInserted, totalSkipped > 0 ? (' ' + T('({0} Duplikate übersprungen)', [totalSkipped]) + '') : '']),
          );
        }
      } catch (err) {
        showToast(T('Import fehlgeschlagen: ') + err.message, 'error');
      } finally {
        migState.importing = false;
        renderMigrationView(document.getElementById('content-container'));
      }
    }

    async function renderMigrationView(container) {
      const cfg = await ensureMigrationConfig();
      const sources = cfg?.sources || [];
      const fieldDefsMap = cfg?.fieldDefinitions || {};
      const activeGuide = sources.find(s => s.id === migState.selectedSource) || sources[0] || {
        id: 'lexoffice',
        name: T('Lexware Office (lexoffice)'),
        stepsDe: [],
        tipsDe: '',
      };
      const p = migState.preview;

      let previewTableHtml = '';
      const invalidClientRows = Array.isArray(p.invalidClientRows) ? p.invalidClientRows : [];
      const invalidInvoiceRows = Array.isArray(p.invalidInvoiceRows) ? p.invalidInvoiceRows : [];
      if (migState.activePreviewTab === 'clients') {
        const invalidBanner = invalidClientRows.length > 0 ? `
          <div style="background:#fffbeb; border:1px solid #fcd34d; border-radius:8px; padding:10px 14px; font-size:12px; color:#92400e; margin-bottom:10px;">
            <b>${icon('alert') + T('{0} fehlerhafte Kundenzeile(n) erkannt:', [invalidClientRows.length])}</b>
            <ul style="margin:6px 0 0 18px; padding:0;">
              ${invalidClientRows.slice(0, 5).map(r => `<li>${esc(r.reason)}</li>`).join('')}
              ${invalidClientRows.length > 5 ? `<li>${T('… und {0} weitere', [invalidClientRows.length - 5])}</li>` : ''}
            </ul>
          </div>
        ` : '';
        if (p.clients.length === 0) {
          previewTableHtml = invalidBanner + ('<div style="padding:24px; text-align:center; color:#64748b;">' + T('Noch keine Kunden geladen') + '</div>');
        } else {
          previewTableHtml = invalidBanner + `
            <table>
              <thead><tr><th>${T('Name / Firma')}</th><th>${T('Kundennummer')}</th><th>${T('Ansprechpartner')}</th><th>${T('Adresse')}</th><th>${T('E-Mail')}</th><th>${T('USt-IdNr. / Leitweg-ID')}</th></tr></thead>
              <tbody>
                ${p.clients.slice(0, 25).map(r => `
                  <tr>
                    <td><b>${esc(r.name)}</b></td>
                    <td>${esc(r.customer_number || '—')}</td>
                    <td>${esc(r.contact_person || '—')}</td>
                    <td>${esc(r.address_line1)}, ${esc(r.postal_code)} ${esc(r.city)}</td>
                    <td>${esc(r.email || '—')}</td>
                    <td>${esc(r.vat_id || r.leitweg_id || '—')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;
        }
      } else if (migState.activePreviewTab === 'products') {
        if (p.products.length === 0) {
          previewTableHtml = ('<div style="padding:24px; text-align:center; color:#64748b;">' + T('Noch keine Produkte geladen') + '</div>');
        } else {
          previewTableHtml = `
            <table>
              <thead><tr><th>${T('Bezeichnung')}</th><th>${T('Beschreibung')}</th><th>${T('Nettopreis')}</th><th>${T('MwSt.')}</th><th>${T('Einheit')}</th></tr></thead>
              <tbody>
                ${p.products.slice(0, 25).map(r => `
                  <tr>
                    <td><b>${esc(r.name)}</b></td>
                    <td>${esc(r.description || '—')}</td>
                    <td>${money(r.price)}</td>
                    <td>${esc(r.tax_rate_percent)} %</td>
                    <td>${esc(r.unit_of_measure)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;
        }
      } else if (migState.activePreviewTab === 'invoices') {
        const invalidInvoiceBanner = invalidInvoiceRows.length > 0 ? `
          <div class="mig-invalid-invoices" role="alert" style="background:#fef2f2; border:1px solid #fca5a5; border-radius:8px; padding:10px 14px; font-size:12px; color:#991b1b; margin-bottom:10px;">
            <b>${icon('alert') + T('{0} Rechnungszeile(n) werden nicht importiert:', [invalidInvoiceRows.length])}</b>
            <ul style="margin:6px 0 0 18px; padding:0;">
              ${invalidInvoiceRows.slice(0, 5).map(r => `<li>${esc(r.reason)}</li>`).join('')}
              ${invalidInvoiceRows.length > 5 ? `<li>${T('… und {0} weitere', [invalidInvoiceRows.length - 5])}</li>` : ''}
            </ul>
          </div>
        ` : '';
        if (p.invoices.length === 0) {
          previewTableHtml = invalidInvoiceBanner + ('<div style="padding:24px; text-align:center; color:#64748b;">' + T('Noch keine Rechnungen geladen') + '</div>');
        } else {
          previewTableHtml = invalidInvoiceBanner + `
            <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:10px 14px; font-size:12px; color:#1e40af; margin-bottom:10px;">
              ${icon('info')}<b>${T('Kunden-Automatik aktiv:')}</b> ${T('Falls ein Rechnungsempfänger noch nicht in Ihrer Kundenliste existiert, legt Rechly ihn beim Import automatisch an.')}
            </div>
            <table>
              <thead><tr><th>${T('Rechnungs-Nr.')}</th><th>${T('Datum')}</th><th>${T('Leistungszeitraum')}</th><th>${T('Kunde')}</th><th>${T('Netto')}</th><th>${T('MwSt.')}</th><th>${T('Brutto')}</th><th>${T('Status')}</th></tr></thead>
              <tbody>
                ${p.invoices.slice(0, 25).map(r => `
                  <tr>
                    <td><b>${esc(r.invoice_number)}</b></td>
                    <td>${dateOrRaw(r.issue_date)}</td>
                    <td>${esc(formatServicePeriod(r.delivery_date, r.delivery_date_until) || '—')}</td>
                    <td>${esc(r.client_name)}</td>
                    <td>${money(r.subtotal)}</td>
                    <td>${money(r.total_vat)}</td>
                    <td><b>${money(r.total_gross)}</b></td>
                    <td><span class="badge" style="background:#e0f2fe; color:#0369a1;">${esc(r.status)}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;
        }
      } else if (migState.activePreviewTab === 'expenses') {
        if (p.expenses.length === 0) {
          previewTableHtml = ('<div style="padding:24px; text-align:center; color:#64748b;">' + T('Noch keine Ausgaben geladen') + '</div>');
        } else {
          previewTableHtml = `
            <table>
              <thead><tr><th>${T('Datum')}</th><th>${T('Lieferant')}</th><th>${T('Beschreibung')}</th><th>${T('Kategorie')}</th><th>${T('Netto')}</th><th>${T('Brutto')}</th></tr></thead>
              <tbody>
                ${p.expenses.slice(0, 25).map(r => `
                  <tr>
                    <td>${dateOrRaw(r.date)}</td>
                    <td><b>${esc(r.vendor_name)}</b></td>
                    <td>${esc(r.description)}</td>
                    <td><span class="badge" style="background:#f1f5f9; color:#334155;">${esc(r.category)}</span></td>
                    <td>${money(r.amount_net)}</td>
                    <td><b>${money(r.amount_gross)}</b></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;
        }
      }

      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Daten-Umzug & Komplett-Import')}</div>
            <div class="page-subtitle">${T('Wechseln Sie in wenigen Minuten von Lexware Office, sevdesk, FastBill, DATEV oder Rechly Web Cloud zu Rechly Desktop.')}</div>
          </div>
        </div>

        <!-- Top Banner: Full Account Backup & Web <-> Desktop Portability -->
        <div class="card" style="background: linear-gradient(135deg, #eef2ff 0%, #ffffff 55%, #f0f9ff 100%); border: 1px solid #c7d2fe;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap;">
            <div>
              <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                <span class="badge" style="background:#dbeafe; color:#1d4ed8; font-weight:700;">${T('Web ⇄ Desktop')}</span>
                <span style="font-weight:700; font-size:15px; color:#0f172a;">${T('Datenhoheit & Komplett-Backup')}</span>
              </div>
              <p style="font-size:13px; color:#475569; margin:0; max-width:720px; line-height:1.45;">
                ${T('Sichern Sie Ihren gesamten Datenbestand (Firmendaten, Kunden, Produkte, Rechnungen, Angebote & Ausgaben) mit einem Klick oder ziehen Sie zwischen Rechly Cloud und der lokalen Rechly Desktop-App um.')}
              </p>
            </div>
            <button class="btn btn-primary" onclick="exportFullRechlyBackupJson()">
              ${icon('download') + T('Komplett-Backup herunterladen (.json)')}
            </button>
          </div>
        </div>

        <!-- Step 1: Source System Selector -->
        <div class="card">
          <div class="card-title">${icon('refresh') + T('1. Quelle wählen: Von welchem Programm möchten Sie wechseln?')}</div>
          <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:12px; margin-bottom:16px;">
            ${sources.map(source => {
              const active = migState.selectedSource === source.id;
              return `
                <div onclick="migState.selectedSource = '${source.id}'; renderMigrationView(document.getElementById('content-container'));"
                     style="border: 2px solid ${active ? '#2563eb' : '#e2e8f0'}; background: ${active ? '#eff6ff' : '#ffffff'}; border-radius: 10px; padding: 12px 14px; cursor: pointer; transition: all 0.15s ease;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px; margin-bottom:6px;">
                    <span style="font-weight:700; font-size:13px; color:#0f172a;">${esc(source.name)}</span>
                    <span class="badge" style="background:${active ? '#dbeafe' : '#f1f5f9'}; color:${active ? '#1d4ed8' : '#475569'}; font-size:10px;">${esc(T(source.badge))}</span>
                  </div>
                  <div style="font-size:11.5px; color:#64748b; line-height:1.35;">${esc(T(source.subtitle))}</div>
                </div>
              `;
            }).join('')}
          </div>

          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:10px;">
              <b style="font-size:13px; color:#0f172a;">${T('So exportieren Sie Ihre Daten aus {0}:', [esc(activeGuide.name)])}</b>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button class="btn btn-secondary btn-sm" onclick="downloadMigrationSampleCsv('clients')">${icon('download') + T('Muster Kunden.csv')}</button>
                <button class="btn btn-secondary btn-sm" onclick="downloadMigrationSampleCsv('products')">${icon('download') + T('Muster Produkte.csv')}</button>
                <button class="btn btn-secondary btn-sm" onclick="downloadMigrationSampleCsv('invoices')">${icon('download') + T('Muster Rechnungen.csv')}</button>
                <button class="btn btn-secondary btn-sm" onclick="downloadMigrationSampleCsv('expenses')">${icon('download') + T('Muster Ausgaben.csv')}</button>
              </div>
            </div>
            <ol style="padding-left:20px; margin:0; font-size:13px; color:#334155; line-height:1.65;">
              ${((RechlyI18n.uiLanguage === 'en' && activeGuide.stepsEn?.length ? activeGuide.stepsEn : activeGuide.stepsDe) || []).map(step => `<li>${esc(step)}</li>`).join('')}
            </ol>
            ${(tip => tip ? `<div style="margin-top:10px; font-size:12px; color:#2563eb; font-weight:600;">
              ${icon('info')}${esc(tip)}
            </div>` : '')((RechlyI18n.uiLanguage === 'en' && activeGuide.tipsEn ? activeGuide.tipsEn : activeGuide.tipsDe) || '')}
          </div>
        </div>

        <!-- Step 2: Upload & Preview -->
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
            <div class="card-title" style="margin-bottom:0;">${icon('upload') + T('2. Dateien hochladen & Vorschau prüfen')}</div>
            ${(migState.csvFiles.length > 0 || migState.eInvoices.length > 0 || migState.backupBundle) ? `
              <button class="btn btn-secondary btn-sm" onclick="resetMigrationWizard()">${icon('refresh') + T('Auswahl zurücksetzen')}</button>
            ` : ''}
          </div>

          <input type="file" id="mig-file-input" multiple accept=".csv,.txt,.xml,.pdf,.json" style="display:none;"
                 onchange="handleMigrationFilesSelected(this.files)">

          <div id="mig-dropzone"
               onclick="document.getElementById('mig-file-input').click()"
               ondragover="event.preventDefault(); this.style.borderColor='#2563eb'; this.style.background='#eff6ff';"
               ondragleave="this.style.borderColor='#cbd5e1'; this.style.background='#f8fafc';"
               ondrop="event.preventDefault(); this.style.borderColor='#cbd5e1'; this.style.background='#f8fafc'; handleMigrationFilesSelected(event.dataTransfer.files);"
               style="border: 2px dashed #cbd5e1; border-radius: 12px; padding: 28px 20px; text-align: center; background: #f8fafc; cursor: pointer; transition: all 0.15s ease;">
            <div class="empty-state-icon">${icon('upload')}</div>
            <div style="font-size:15px; font-weight:700; color:#0f172a; margin-bottom:4px;">
              ${migState.parsingFiles
                ? T('Dateien werden analysiert…')
                : T('CSV-, XRechnung- (.xml), ZUGFeRD- (.pdf) oder Backup-Dateien (.json) hierher ziehen')}
            </div>
            <div style="font-size:12px; color:#64748b; margin-bottom:12px;">
              ${T('Sie können mehrere Dateien gleichzeitig auswählen (z. B. Kunden.csv + Artikel.csv + Rechnungen.csv oder mehrere E-Rechnungen).')}
            </div>
            <button class="btn btn-primary btn-sm" type="button">${T('Dateien auswählen')}</button>
          </div>

          <!-- Loaded CSV Files & Column Mapping Inspector -->
          ${migState.csvFiles.length > 0 ? `
            <div style="margin-top:20px;">
              <div style="font-weight:700; font-size:14px; margin-bottom:10px;">${T('Geladene CSV-Dateien & Spalten-Zuordnung')}</div>
              ${migState.csvFiles.map(entry => {
                const defs = fieldDefsMap[entry.entityType] || [];
                const isOpen = Boolean(migState.openMappings[entry.id]);
                return `
                  <div style="border:1px solid #e2e8f0; border-radius:8px; padding:12px 14px; margin-bottom:10px; background:#ffffff;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                      <div style="display:flex; align-items:center; gap:8px;">
                        <span>${icon('file')}<b>${esc(entry.fileName)}</b></span>
                        <span class="badge" style="background:#e0e7ff; color:#3730a3;">${T('{0} Zeilen', [entry.rows.length])}</span>
                        ${entry.detectedSource !== 'generic' ? `<span class="badge" style="background:#f3e8ff; color:#6b21a8;">${T('{0} erkannt', [esc(entry.detectedSource.toUpperCase())])}</span>` : ''}
                      </div>
                      <div style="display:flex; align-items:center; gap:8px;">
                        <span style="font-size:12px; color:#64748b;">${T('Datentyp:')}</span>
                        <select onchange="changeMigCsvEntityType('${entry.id}', this.value)" style="padding:4px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12px;">
                          <option value="clients" ${entry.entityType === 'clients' ? 'selected' : ''}>${T('Kunden / Kontakte')}</option>
                          <option value="products" ${entry.entityType === 'products' ? 'selected' : ''}>${T('Produkte / Leistungen')}</option>
                          <option value="invoices" ${entry.entityType === 'invoices' ? 'selected' : ''}>${T('Ausgangsrechnungen')}</option>
                          <option value="expenses" ${entry.entityType === 'expenses' ? 'selected' : ''}>${T('Ausgaben / Belege')}</option>
                        </select>
                        <button class="btn btn-secondary btn-sm btn-icon" style="color:#ef4444;" title="${T('Datei entfernen')}" aria-label="${T('Datei entfernen')}" onclick="removeMigCsvFile('${entry.id}')">${icon('x')}</button>
                      </div>
                    </div>
                    <div style="margin-top:8px;">
                      <button class="btn btn-secondary btn-sm" onclick="toggleMigMappingOpen('${entry.id}')">
                        ${icon('sliders') + T('Spalten-Zuordnung')} ${isOpen ? T('ausblenden') : T('prüfen / anpassen')} ${T('({0} Spalten automatisch erkannt)', [Object.keys(entry.mapping).length])}
                      </button>
                      ${isOpen ? `
                        <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:10px; margin-top:12px; padding-top:12px; border-top:1px solid #f1f5f9;">
                          ${defs.map(field => `
                            <div class="form-group" style="gap:4px;">
                              <label style="font-size:11px;">${esc(RechlyI18n.uiLanguage === 'en' && field.labelEn ? field.labelEn : field.labelDe)}</label>
                              <select onchange="changeMigColumnMapping('${entry.id}', '${field.key}', this.value)" style="padding:5px 8px; font-size:12px;">
                                <option value="">${T('— Nicht zugeordnet —')}</option>
                                ${entry.headers.map(h => `<option value="${esc(h)}" ${entry.mapping[field.key] === h ? 'selected' : ''}>${esc(h)}</option>`).join('')}
                              </select>
                            </div>
                          `).join('')}
                        </div>
                      ` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}

          <!-- Loaded E-Invoices Mode Switcher -->
          ${migState.eInvoices.length > 0 ? `
            <div style="margin-top:16px; border:1px solid #c7d2fe; background:#eef2ff; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
              <div>
                <b>${icon('file') + T('{0} E-Rechnungen (XRechnung / ZUGFeRD) geladen', [migState.eInvoices.length])}</b>
                <div style="font-size:12px; color:#475569;">${T('Wie sollen diese E-Rechnungen importiert werden?')}</div>
              </div>
              <div style="display:flex; gap:6px;">
                <button class="btn btn-sm ${migState.eInvoiceMode === 'outgoing' ? 'btn-primary' : 'btn-secondary'}" onclick="setMigEInvoiceMode('outgoing')">${T('Als eigene Ausgangsrechnungen (+ Kunden)')}</button>
                <button class="btn btn-sm ${migState.eInvoiceMode === 'incoming' ? 'btn-primary' : 'btn-secondary'}" onclick="setMigEInvoiceMode('incoming')">${T('Als Eingangsrechnungen (Ausgaben)')}</button>
              </div>
            </div>
          ` : ''}

          <!-- Loaded Full Backup Banner -->
          ${migState.backupBundle ? `
            <div style="margin-top:16px; border:1px solid #bae6fd; background:#f0f9ff; border-radius:10px; padding:14px;">
              <b style="color:#0369a1;">${icon('check') + T('Rechly Komplett-Backup vom')} ${new Date(migState.backupBundle.exportedAt || Date.now()).toLocaleDateString(uiLocale())} ${T('bereit zur Wiederherstellung')}</b>
              <div style="font-size:12px; color:#0c4a6e; margin-top:4px;">
                ${T('Enthält {0} Kunden, {1} Produkte, {2} Rechnungen, {3} Angebote und {4} Ausgaben.', [migState.backupBundle.clients?.length || 0, migState.backupBundle.products?.length || 0, migState.backupBundle.invoices?.length || 0, migState.backupBundle.offers?.length || 0, migState.backupBundle.expenses?.length || 0])}
              </div>
            </div>
          ` : ''}

          <!-- Live Data Preview -->
          ${(p.totalItems > 0 || invalidClientRows.length > 0 || invalidInvoiceRows.length > 0 || p.hasCompany) ? `
            <div style="margin-top:20px; padding-top:16px; border-top:1px solid #e2e8f0;">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:14px;">
                <div>
                  <div style="font-weight:700; font-size:15px;">${T('Live-Vorschau der erkannten Daten')}</div>
                  <div style="font-size:12px; color:#64748b;">${T('Prüfen Sie vor dem Import die erkannten Kunden, Produkte, Rechnungen und Ausgaben.')}</div>
                </div>
                <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
                  <label style="font-size:12px; font-weight:600; display:flex; align-items:center; gap:6px; cursor:pointer;">
                    <input type="checkbox" ${migState.skipDuplicates ? 'checked' : ''} onchange="migState.skipDuplicates = this.checked">
                    ${T('Duplikate automatisch überspringen (Empfohlen)')}
                  </label>
                  <button class="btn btn-primary" ${migState.importing ? 'disabled' : ''} onclick="executeMigrationNow()">
                    ${icon('download')}${migState.importing ? T('Importiere…') : T('Jetzt {0} Datensätze importieren', [p.totalItems])}
                  </button>
                </div>
              </div>

              <div class="ai-tabs" style="margin-bottom:12px;">
                <button class="ai-tab-btn ${migState.activePreviewTab === 'clients' ? 'active' : ''}" onclick="migState.activePreviewTab='clients'; renderMigrationView(document.getElementById('content-container'))">
                  ${icon('users') + T('Kunden ({0})', [p.clients.length])}
                </button>
                <button class="ai-tab-btn ${migState.activePreviewTab === 'products' ? 'active' : ''}" onclick="migState.activePreviewTab='products'; renderMigrationView(document.getElementById('content-container'))">
                  ${icon('package') + T('Produkte ({0})', [p.products.length])}
                </button>
                <button class="ai-tab-btn ${migState.activePreviewTab === 'invoices' ? 'active' : ''}" onclick="migState.activePreviewTab='invoices'; renderMigrationView(document.getElementById('content-container'))">
                  ${icon('file') + T('Rechnungen ({0})', [p.invoices.length])}
                </button>
                <button class="ai-tab-btn ${migState.activePreviewTab === 'expenses' ? 'active' : ''}" onclick="migState.activePreviewTab='expenses'; renderMigrationView(document.getElementById('content-container'))">
                  ${icon('receipt') + T('Ausgaben ({0})', [p.expenses.length])}
                </button>
              </div>

              ${previewTableHtml}
            </div>
          ` : ''}
        </div>

        <!-- Step 3: Import Result Breakdown -->
        ${migState.importResult ? (() => {
          const r = migState.importResult;
          const totalInserted =
            r.clients.inserted + r.products.inserted + r.invoices.inserted + r.expenses.inserted + r.offers.inserted;
          const totalSkipped =
            r.clients.skipped + r.products.skipped + r.invoices.skipped + r.expenses.skipped + r.offers.skipped;
          const totalFailed =
            (r.clients.failed || 0) + (r.products.failed || 0) + (r.invoices.failed || 0) + (r.expenses.failed || 0) + (r.offers.failed || 0);
          const allFailed = totalFailed > 0 && totalInserted === 0 && !r.companyUpdated;
          const hasFailures = totalFailed > 0;
          const cardBorder = allFailed ? '#fca5a5' : hasFailures ? '#fcd34d' : '#86efac';
          const cardBg = allFailed ? '#fef2f2' : hasFailures ? '#fffbeb' : '#f0fdf4';
          const headingColor = allFailed ? '#991b1b' : hasFailures ? '#92400e' : '#14532d';
          const subColor = allFailed ? '#b91c1c' : hasFailures ? '#b45309' : '#166534';
          const headingText = allFailed
            ? icon('x') + T('Import fehlgeschlagen – keine Datensätze importiert')
            : hasFailures
              ? icon('alert') + T('Import mit Fehlern abgeschlossen')
              : icon('check') + T('Daten-Umzug erfolgreich abgeschlossen!');
          const errors = Array.isArray(r.errors) ? r.errors : [];
          const tile = (label, counters) => `
              <div style="background:#ffffff; border:1px solid ${cardBorder}; border-radius:8px; padding:12px;">
                <div style="font-size:11px; color:#64748b;">${label}</div>
                <div style="font-size:18px; font-weight:800; color:#15803d;">+${counters.inserted}</div>
                <div style="font-size:11px; color:#94a3b8;">${T('{0} Duplikate übersprungen', [counters.skipped])}</div>
                ${(counters.failed || 0) > 0 ? `<div style="font-size:11px; color:#dc2626; font-weight:600;">${T('{0} fehlgeschlagen', [counters.failed])}</div>` : ''}
              </div>`;
          return `
          <div class="card" style="border: 2px solid ${cardBorder}; background: ${cardBg};">
            <div style="font-weight:800; font-size:16px; color:${headingColor}; margin-bottom:4px;">${headingText}</div>
            <p style="font-size:13px; color:${subColor}; margin-bottom:14px;">${T('{0} importiert, {1} übersprungen (Duplikate), {2} fehlgeschlagen.', [totalInserted, totalSkipped, totalFailed])}</p>
            <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:12px; margin-bottom:14px;">
              ${tile(T('Kunden'), r.clients)}
              ${tile(T('Produkte'), r.products)}
              ${tile(T('Rechnungen'), r.invoices)}
              ${tile(T('Ausgaben'), r.expenses)}
            </div>
            ${errors.length > 0 ? `
              <div style="background:#ffffff; border:1px solid #fecaca; border-radius:8px; padding:10px 12px; margin-bottom:14px; font-size:12px; color:#991b1b;">
                <div style="font-weight:700; margin-bottom:4px;">${T('Fehlerdetails:')}</div>
                <ul style="margin:0 0 0 18px; padding:0;">
                  ${errors.slice(0, 5).map(err => `<li>${esc(err)}</li>`).join('')}
                  ${errors.length > 5 ? `<li>${T('… und {0} weitere Fehler', [errors.length - 5])}</li>` : ''}
                </ul>
              </div>
            ` : ''}
            <div style="display:flex; gap:8px;">
              <button class="btn btn-primary btn-sm" onclick="showView('clients')">${T('Zu den Kunden')}</button>
              <button class="btn btn-secondary btn-sm" onclick="showView('invoices')">${T('Zu den Rechnungen')}</button>
              <button class="btn btn-secondary btn-sm" onclick="showView('expenses')">${T('Zu den Ausgaben')}</button>
            </div>
          </div>`;
        })() : ''}
      `;
    }

    // ─── View 8: Offline Tools & Rechner ───
    function renderToolsView(container) {
      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Lokale Offline Rechner')}</div>
            <div class="page-subtitle">${T('Nützliche Rechentools für Selbstständige ohne Internetverbindung.')}</div>
          </div>
        </div>
        <div class="form-grid">
          <div class="card">
            <h3 style="font-size:15px; margin-bottom:12px;">${T('MwSt-Rechner (19% / 7%)')}</h3>
            <div class="form-group" style="margin-bottom:10px;">
              <label>${T('Nettobetrag (€)')}</label>
              <input type="text" inputmode="decimal" id="calc-net" value="100" oninput="calcVat()">
            </div>
            <div id="calc-vat-res" style="font-size:13px; color:#475569;">
              ${T('19% MwSt:')} <b>${money(19)}</b> ${T('| Brutto:')} <b>${money(119)}</b>
            </div>
          </div>

          <div class="card">
            <h3 style="font-size:15px; margin-bottom:12px;">${T('Skonto-Rechner')}</h3>
            <div class="form-group" style="margin-bottom:10px;">
              <label>${T('Rechnungsbetrag (€)')}</label>
              <input type="text" inputmode="decimal" id="calc-skonto-gross" value="1000" oninput="calcSkonto()">
            </div>
            <div class="form-group" style="margin-bottom:10px;">
              <label>${T('Skontosatz (%)')}</label>
              <input type="text" inputmode="decimal" id="calc-skonto-pct" value="2" oninput="calcSkonto()">
            </div>
            <div id="calc-skonto-res" style="font-size:13px; color:#475569;">
              ${T('Abzug:')} <b>${money(20)}</b> ${T('| Zahlbetrag:')} <b>${money(980)}</b>
            </div>
          </div>
        </div>
      `;
    }

    function calcVat() {
      const net = parseDecimalInput(document.getElementById('calc-net').value) || 0;
      const vat = net * 0.19;
      document.getElementById('calc-vat-res').innerHTML = `${T('19% MwSt:')} <b>${money(vat)}</b> ${T('| Brutto:')} <b>${money(net + vat)}</b>`;
    }

    function calcSkonto() {
      const gross = parseDecimalInput(document.getElementById('calc-skonto-gross').value) || 0;
      const pct = parseDecimalInput(document.getElementById('calc-skonto-pct').value) || 0;
      const discount = gross * (pct / 100);
      document.getElementById('calc-skonto-res').innerHTML = `${T('Abzug:')} <b>${money(discount)}</b> ${T('| Zahlbetrag:')} <b>${money(gross - discount)}</b>`;
    }

    let currentSettingsLogo = null;

    async function normalizeLogoFile(file) {
      if (!file) throw new Error(T('Keine Datei ausgewählt.'));
      if (file.size > 5 * 1024 * 1024) throw new Error(T('Die Bilddatei ist zu groß (maximal 5 MB erlaubt).'));
      if (!file.type.startsWith('image/')) throw new Error(T('Bitte wählen Sie eine gültige Bilddatei (PNG, JPG, WebP) aus.'));

      // SVG als Vektor direkt übernehmen (kein Canvas-Raster nötig, bleibt scharf im Druck).
      if (file.type === 'image/svg+xml') {
        const text = await file.text();
        if (!text.includes('<svg')) throw new Error(T('Die SVG-Datei konnte nicht verarbeitet werden.'));
        if (text.length > 1024 * 1024) throw new Error(T('Die SVG-Datei ist zu groß (maximal 1 MB erlaubt).'));
        return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`;
      }

      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error(T('Die Bilddatei konnte nicht verarbeitet werden.')));
        };
        img.onload = () => {
          URL.revokeObjectURL(url);
          const maxWidth = 600;
          const width = img.naturalWidth || img.width;
          const height = img.naturalHeight || img.height;
          if (!width || !height) {
            return reject(new Error(T('Ungültige Bildabmessungen.')));
          }
          const scale = Math.min(1, maxWidth / width);
          const targetWidth = Math.max(1, Math.round(width * scale));
          const targetHeight = Math.max(1, Math.round(height * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error(T('Canvas konnte nicht initialisiert werden.')));
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          resolve(canvas.toDataURL('image/png'));
        };
        img.src = url;
      });
    }

    async function handleLogoFileSelect(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        const normalized = await normalizeLogoFile(file);
        currentSettingsLogo = normalized;
        const box = document.getElementById('settings-logo-preview-box');
        if (box) {
          box.innerHTML = `<img id="settings-logo-img" src="${normalized}" alt="${T('Firmenlogo')}" style="max-width:100%; max-height:100%; object-fit:contain;">`;
        }
        const removeBtn = document.getElementById('settings-logo-remove-btn');
        if (removeBtn) removeBtn.style.display = 'inline-block';
        setSettingsDirty(true);
        renderSettingsPreview();
        showToast(T('Firmenlogo geladen. Klicken Sie auf "Speichern", um die Änderung zu sichern.'));
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        event.target.value = '';
      }
    }

    function handleRemoveLogo() {
      currentSettingsLogo = null;
      const box = document.getElementById('settings-logo-preview-box');
      if (box) {
        box.innerHTML = `<span id="settings-logo-placeholder" style="color:#94a3b8; font-size:12px; text-align:center;">${T('Kein Logo hinterlegt')}</span>`;
      }
      const removeBtn = document.getElementById('settings-logo-remove-btn');
      if (removeBtn) removeBtn.style.display = 'none';
      setSettingsDirty(true);
      renderSettingsPreview();
      showToast(T('Firmenlogo entfernt. Klicken Sie auf "Speichern", um die Änderung zu sichern.'));
    }

    // ─── View 9: Settings & AI Configuration ───
    let settingsTab = 'company';
    let settingsTextKind = 'invoice';
    let settingsDirty = false;
    let settingsPreviewTimer = null;
    const SETTINGS_TABS = [
      ['company', 'Unternehmen'],
      ['design', 'Rechnungsdesign'],
      ['ai', 'KI-Assistent'],
      ['data', 'Sprache & Daten'],
    ];

    function renderSettingsView(container) {
      const comp = currentStore.company || {};
      currentSettingsLogo = comp.logo_base64 || null;
      const ai = currentStore.aiSettings || {};
      const activeProvider = ai.active_provider || 'ollama';
      selectedAiProvider = activeProvider;
      settingsDirty = false;
      const accentHex = RechlyDocStyle.resolveAccentColor(comp);
      const accentChoice = RechlyDocStyle.ACCENT_PRESETS.some(preset => preset.hex === accentHex) ? accentHex : 'custom';

      container.innerHTML = `
        <div class="page-header">
          <div>
            <div class="page-title">${T('Einstellungen')}</div>
            <div class="page-subtitle">${T('Firmendaten, Rechnungsdesign, KI-Assistent und Datensicherung.')}</div>
          </div>
          <div style="display:flex; gap:10px;">
            <button class="btn btn-secondary" onclick="manualCheckForUpdates()">${icon('refresh') + T('Nach Updates suchen')}</button>
            <button class="btn btn-secondary" onclick="showOnboarding()">${icon('wand') + T('Einrichtungsassistent')}</button>
          </div>
        </div>

        <div class="filter-tabs settings-tabs" role="tablist" aria-label="${T('Bereiche der Einstellungen')}">
          ${SETTINGS_TABS.map(([id, label]) => `<button type="button" role="tab" class="filter-tab ${settingsTab === id ? 'selected' : ''}" id="settings-tab-${id}" aria-controls="settings-panel-${id}" aria-selected="${settingsTab === id}" tabindex="${settingsTab === id ? '0' : '-1'}" onclick="selectSettingsTab('${id}')" onkeydown="onSettingsTabKey(event)">${T(label)}</button>`).join('')}
        </div>

        <div id="settings-body">
        <section class="settings-panel" id="settings-panel-company" role="tabpanel" aria-labelledby="settings-tab-company" data-settings-tab="company" ${settingsTab === 'company' ? '' : 'hidden'}>
        <!-- Company Profile -->
        <div class="card">
          <div class="card-title">${icon('building') + T('Unternehmensdaten & Bankverbindung')}</div>
          <div class="form-grid">
            <div class="form-group"><label>${T('Firmenname')}</label><input type="text" id="set-name" value="${esc(comp.name || '')}"></div>
            <div class="form-group"><label>${T('Rechtsform')}</label><input type="text" id="set-legal" value="${esc(comp.legal_form || '')}"></div>
            <div class="form-group"><label for="set-directors">${T('Geschäftsführer (optional)')}</label><input type="text" id="set-directors" maxlength="255" value="${esc(comp.managing_directors || '')}" placeholder="${T('z. B. Max Mustermann')}" aria-describedby="set-directors-hint"><small id="set-directors-hint" style="font-size:11px; color:#64748b;">${T('Für GmbH und UG Pflicht (§ 35a GmbHG). Steht in der Fußzeile unter der Rechtsform.')}</small></div>
            <div class="form-group"><label for="set-register-court">${T('Registergericht (optional)')}</label><input type="text" id="set-register-court" maxlength="100" value="${esc(comp.register_court || '')}" placeholder="${T('z. B. Amtsgericht Musterstadt')}" aria-describedby="set-register-hint"></div>
            <div class="form-group"><label for="set-register-number">${T('Registernummer (optional)')}</label><input type="text" id="set-register-number" maxlength="100" value="${esc(comp.commercial_register_number || '')}" placeholder="${T('z. B. HRB 12345')}" aria-describedby="set-register-hint"><small id="set-register-hint" style="font-size:11px; color:#64748b;">${T('Für Firmen im Handelsregister. Beides steht in der Fußzeile und in der E-Rechnung (BT-33 und BT-30).')}</small></div>
            <div class="form-group"><label>${T('Straße & Hausnummer')}</label><input type="text" id="set-addr" value="${esc(comp.address_line1 || '')}"></div>
            <div class="form-group"><label>${T('PLZ')}</label><input type="text" id="set-plz" value="${esc(comp.postal_code || '')}"></div>
            <div class="form-group"><label>${T('Stadt')}</label><input type="text" id="set-city" value="${esc(comp.city || '')}"></div>
            <div class="form-group"><label>${T('Land (ISO-Code)')}</label><input type="text" id="set-country" value="${esc(comp.country || 'DE')}" placeholder="DE"></div>
            <div class="form-group"><label>${T('E-Mail-Adresse (BT-34)')}</label><input type="email" id="set-email" value="${esc(comp.email || '')}" placeholder="rechnung@meine-firma.de"></div>
            <div class="form-group"><label>${T('Telefon')}</label><input type="tel" id="set-phone" value="${esc(comp.phone || '')}"></div>
            <div class="form-group"><label for="set-fax">${T('Fax (optional)')}</label><input type="tel" id="set-fax" value="${esc(comp.fax || '')}"></div>
            <div class="form-group"><label for="set-website">${T('Webseite (optional)')}</label><input type="text" id="set-website" value="${esc(comp.website || '')}" placeholder="www.meine-firma.de"></div>
            <div class="form-group"><label>${T('USt-IdNr.')}</label><input type="text" id="set-vat" value="${esc(comp.vat_id || '')}"></div>
            <div class="form-group"><label>${T('Steuernummer')}</label><input type="text" id="set-tax" value="${esc(comp.tax_number || '')}" placeholder="${T('z. B. 21/123/45678 oder 35123/45678 (BW)')}"></div>
            <div class="form-group"><label>IBAN</label><input type="text" id="set-iban" value="${esc(comp.bank_iban || '')}"></div>
            <div class="form-group"><label>BIC</label><input type="text" id="set-bic" value="${esc(comp.bank_bic || '')}"></div>
            <div class="form-group"><label>${T('Bankname')}</label><input type="text" id="set-bank" value="${esc(comp.bank_name || '')}"></div>
            <div class="form-group" style="grid-column: 1 / -1; font-size:12px; color:#64748b; margin-bottom:-6px;"><b style="color:#334155;">${T('Zweite Bankverbindung (optional)')}</b> ${T('– erscheint nur in der Fußzeile. GiroCode, XRechnung und ZUGFeRD nutzen immer die erste Bankverbindung.')}</div>
            <div class="form-group"><label for="set-iban2">${T('IBAN (2. Konto)')}</label><input type="text" id="set-iban2" value="${esc(comp.bank2_iban || '')}"></div>
            <div class="form-group"><label for="set-bic2">${T('BIC (2. Konto)')}</label><input type="text" id="set-bic2" value="${esc(comp.bank2_bic || '')}"></div>
            <div class="form-group"><label for="set-bank2">${T('Bankname (2. Konto)')}</label><input type="text" id="set-bank2" value="${esc(comp.bank2_name || '')}"></div>
            <div class="form-group">
              <label for="set-seller-gln-value">${T('Verkäufer-GLN / Verkäuferkennung (optional)')}</label>
              <input type="text" id="set-seller-gln-value" value="${esc(comp.seller_identifier?.value || '')}" placeholder="z. B. 4012345000009">
            </div>
            <div class="form-group">
              <label for="set-seller-gln-scheme">${T('Schema Verkäuferkennung')}</label>
              <select id="set-seller-gln-scheme">
                <option value="0088" ${!comp.seller_identifier?.value || comp.seller_identifier?.scheme === '0088' ? 'selected' : ''}>${T('GLN (13 Ziffern)')}</option>
                <option value="" ${comp.seller_identifier?.value && !comp.seller_identifier?.scheme ? 'selected' : ''}>${T('Ohne Schema (interne Kennung)')}</option>
              </select>
            </div>
          </div>
          <div class="form-group" style="margin-top:12px;">
            <label>
              <input type="checkbox" id="set-smallbiz" ${comp.is_small_business ? 'checked' : ''}>
              <b>${T('Kleinunternehmerregelung (§ 19 UStG) aktivieren')}</b> ${T('(Rechnungen ohne Ausweis der Umsatzsteuer)')}
            </label>
          </div>
        </div>
        </section>

        <section class="settings-panel" id="settings-panel-design" role="tabpanel" aria-labelledby="settings-tab-design" data-settings-tab="design" ${settingsTab === 'design' ? '' : 'hidden'}>
          <div class="settings-design-grid">
            <div class="settings-design-fields">
        <div class="card" id="settings-layout-card">
          <div class="card-title">${icon('palette') + T('Rechnungs-Design & Druckvorlage')}</div>
          <p class="settings-card-hint">${T('Wählen Sie das Standard-Layout für Rechnungen, Druck und PDF-Exporte:')}</p>
          <div class="settings-template-options">
            ${[
              ['classic', icon('landmark') + T('DIN 5008 Klassisch'), T('Deutscher Geschäftsstandard, Absenderzeile, 45mm Adressfenster, 3-Spalten-Fußzeile.')],
              ['modern', icon('layout') + T('Modern'), T('Stilvolle Akzentleiste, Adress- und Datenkarten, hervorgehobener Brutto-Block.')],
              ['minimal', icon('sparkles') + T('Minimal'), T('Viel Weißraum, dezente Haarlinien-Trenner, puristische Eleganz.')],
            ].map(([value, title, text]) => `
            <label class="settings-template-option">
              <input type="radio" name="set-tpl" value="${value}" ${(comp.invoice_template || 'classic') === value ? 'checked' : ''}>
              <b>${title}</b>
              <span>${text}</span>
            </label>`).join('')}
          </div>
          <label style="display:flex; gap:8px; align-items:flex-start; margin-top:16px;">
            <input type="checkbox" id="set-rechly-credit" ${comp.show_rechly_credit === false ? '' : 'checked'} style="margin-top:3px;">
            <span>
              <b>${T('Rechly-Hinweis im PDF')}</b>
              <span style="display:block; font-size:12px; color:#64748b; margin-top:2px;">${T('Druckt unten eine kleine graue Zeile „Erstellt mit Rechly · rechly.de“ auf Rechnungen, Gutschriften und Angebote. Nur im PDF und Ausdruck, nicht in den E-Rechnungsdaten (XML).')}</span>
            </span>
          </label>
          <div class="settings-doc-text-size" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:16px;">
            <label for="set-pdf-font-size" style="font-weight:600; margin:0;">${T('Schriftgröße im Dokument:')}</label>
            <select id="set-pdf-font-size" aria-describedby="set-pdf-font-size-hint">
              <option value="compact" ${comp.pdf_font_size === 'compact' ? 'selected' : ''}>${T('Kompakt')}</option>
              <option value="normal" ${comp.pdf_font_size !== 'compact' && comp.pdf_font_size !== 'large' ? 'selected' : ''}>${T('Normal (Standard)')}</option>
              <option value="large" ${comp.pdf_font_size === 'large' ? 'selected' : ''}>${T('Groß')}</option>
            </select>
            <span id="set-pdf-font-size-hint" style="flex-basis:100%; font-size:12px; color:#64748b;">${T('Verkleinert oder vergrößert Firmenname, Positionen und Summen. Adressfeld und Fußzeile bleiben an ihrem Platz.')}</span>
          </div>
          <label style="display:flex; gap:8px; align-items:flex-start; margin-top:14px;">
            <input type="checkbox" id="set-return-address" ${comp.show_return_address_line === false ? '' : 'checked'} style="margin-top:3px;">
            <span>
              <b>${T('Absenderzeile über der Empfängeradresse')}</b>
              <span style="display:block; font-size:12px; color:#64748b; margin-top:2px;">${T('Die kleine Zeile mit Ihrer Anschrift ist für Fensterumschläge gedacht (DIN 5008 Klassisch und Mahnungen). Wenn Sie keine Fensterumschläge nutzen, können Sie sie ausblenden. Die Empfängeradresse bleibt an ihrem Platz.')}</span>
            </span>
          </label>
        </div>
        <!-- Company Logo Card -->
        <div class="card">
          <div class="card-title">${icon('image') + T('Firmenlogo (Rechnungskopf)')}</div>
          <p style="font-size:13px; color:#64748b; margin-bottom:14px;">
            ${T('Laden Sie Ihr Firmenlogo hoch. Es wird automatisch in der Rechnungsvorschau und auf gedruckten PDFs (DIN 5008, Modern & Minimal) im Briefkopf dargestellt.')}
          </p>
          <div style="display:flex; align-items:center; gap:20px; flex-wrap:wrap;">
            <div id="settings-logo-preview-box" style="width:200px; height:80px; border:2px dashed #cbd5e1; border-radius:8px; display:flex; align-items:center; justify-content:center; background:#f8fafc; overflow:hidden; padding:6px;">
              ${comp.logo_base64 ? `<img id="settings-logo-img" src="${comp.logo_base64}" alt="${T('Firmenlogo')}" style="max-width:100%; max-height:100%; object-fit:contain;">` : `<span id="settings-logo-placeholder" style="color:#94a3b8; font-size:12px; text-align:center;">${T('Kein Logo hinterlegt')}</span>`}
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <input type="file" id="settings-logo-input" accept="image/png,image/jpeg,image/webp,image/svg+xml" style="display:none;" onchange="handleLogoFileSelect(event)">
              <div style="display:flex; gap:8px;">
                <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('settings-logo-input').click()">${icon('folder') + T('Logo auswählen')}</button>
                <button type="button" id="settings-logo-remove-btn" class="btn btn-secondary btn-sm" style="color:#ef4444; ${comp.logo_base64 ? '' : 'display:none;'}" onclick="handleRemoveLogo()">${icon('x') + T('Logo entfernen')}</button>
              </div>
              <span style="font-size:11px; color:#94a3b8;">${T('Format: PNG, JPG oder WebP (max. 5 MB). Wird automatisch für den Druck optimiert.')}</span>
              <div style="display:flex; align-items:center; gap:8px; margin-top:4px;">
                <label for="set-logo-size" style="font-size:12px; font-weight:600; color:#334155; margin:0;">${T('Logo-Größe im Dokument:')}</label>
                <select id="set-logo-size" style="padding:4px 8px; font-size:12px; border:1px solid #cbd5e1; border-radius:6px; background:#fff;">
                  <option value="small" ${comp.logo_size === 'small' ? 'selected' : ''}>${T('Klein')}</option>
                  <option value="medium" ${!comp.logo_size || comp.logo_size === 'medium' ? 'selected' : ''}>${T('Mittel (Standard)')}</option>
                  <option value="large" ${comp.logo_size === 'large' ? 'selected' : ''}>${T('Groß')}</option>
                </select>
              </div>
            </div>
          </div>
        </div>
        <div class="card" id="settings-accent-card">
          <div class="card-title">${icon('palette') + T('Akzentfarbe')}</div>
          <p class="settings-card-hint">${T('Klassisch: Dokumenttitel und Linie am Zahlungshinweis. Modern: Kopfzeile, Überschriften und Gesamtbetrag. Minimal: Dokumenttitel. Sehr helle Farben sind gesperrt, damit der Ausdruck lesbar bleibt.')}</p>
          <div class="accent-swatches" role="radiogroup" aria-label="${T('Akzentfarbe')}">
            ${RechlyDocStyle.ACCENT_PRESETS.map(preset => `
            <label class="accent-swatch" title="${T(preset.name)}">
              <input type="radio" name="set-accent" value="${preset.hex}" ${accentChoice === preset.hex ? 'checked' : ''}>
              <span class="accent-dot" style="--swatch:${preset.hex}"></span>
              <span class="accent-name">${T(preset.name)}</span>
            </label>`).join('')}
            <label class="accent-swatch" title="${T('Eigene Farbe')}">
              <input type="radio" name="set-accent" value="custom" ${accentChoice === 'custom' ? 'checked' : ''}>
              <span class="accent-dot accent-dot-custom" id="set-accent-custom-dot" style="--swatch:${esc(accentHex)}"></span>
              <span class="accent-name">${T('Eigene Farbe')}</span>
            </label>
          </div>
          <div class="accent-custom-row" id="set-accent-custom-row" ${accentChoice === 'custom' ? '' : 'hidden'}>
            <input type="color" id="set-accent-picker" value="${esc(accentHex)}" aria-label="${T('Farbe wählen')}">
            <input type="text" id="set-accent-hex" value="${esc(accentHex)}" maxlength="7" spellcheck="false" aria-label="${T('Farbcode (#RRGGBB)')}" aria-describedby="set-accent-error">
          </div>
          <p class="field-error" id="set-accent-error" role="alert" hidden></p>
        </div>
        <div class="card" id="settings-texts-card">
          <div class="settings-card-head">
            <div class="card-title" style="margin:0;">${icon('mail') + T('Texte')}</div>
            <div class="filter-tabs" role="group" aria-label="${T('Dokumentart')}">
              <button type="button" class="filter-tab ${settingsTextKind === 'invoice' ? 'selected' : ''}" aria-pressed="${settingsTextKind === 'invoice'}" data-text-kind="invoice" onclick="setSettingsTextKind('invoice')">${T('Rechnungen')}</button>
              <button type="button" class="filter-tab ${settingsTextKind === 'offer' ? 'selected' : ''}" aria-pressed="${settingsTextKind === 'offer'}" data-text-kind="offer" onclick="setSettingsTextKind('offer')">${T('Angebote')}</button>
            </div>
          </div>
          <p class="settings-card-hint">${T('Stehen über und unter den Positionen. Den Einleitungstext können Sie in jeder Rechnung und jedem Angebot noch ändern. Gutschriften erhalten keinen Schlusstext.')}</p>
          ${['invoice', 'offer'].map(kind => `
          <div class="settings-texts" data-kind="${kind}" ${settingsTextKind === kind ? '' : 'hidden'}>
            ${kind === 'invoice' ? `
            <div class="form-group">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
              <label for="set-intro-invoice" style="margin:0;">${T('Standard-Einleitungstext für Rechnungen')}</label>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" id="set-intro-invoice-wir" onclick="applySettingsIntroPreset('invoice', 'wir')">${T('Wir-Variante')}</button>
                <button type="button" class="btn btn-secondary btn-sm" id="set-intro-invoice-ich" onclick="applySettingsIntroPreset('invoice', 'ich')">${T('Ich-Variante')}</button>
                <button type="button" class="btn btn-secondary btn-sm" id="set-intro-invoice-none" onclick="applySettingsIntroPreset('invoice', 'none')">${T('Kein Einleitungstext')}</button>
              </div>
            </div>
            <textarea id="set-intro-invoice" rows="3" maxlength="1000" data-counter="set-intro-invoice-count" placeholder="${T('Leer lassen für Rechnungen ohne Anrede / Einleitungstext')}">${esc(resolveDocumentIntroText('invoice', undefined, comp))}</textarea>
              <div class="settings-text-meta"><span>${T('Erscheint im Layout DIN 5008 Klassisch.')}</span><span id="set-intro-invoice-count" class="char-count" aria-hidden="true"></span></div>
            </div>` : `
            <div class="form-group">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
              <label for="set-intro-offer" style="margin:0;">${T('Standard-Einleitungstext für Angebote')}</label>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" id="set-intro-offer-wir" onclick="applySettingsIntroPreset('offer', 'wir')">${T('Wir-Variante')}</button>
                <button type="button" class="btn btn-secondary btn-sm" id="set-intro-offer-ich" onclick="applySettingsIntroPreset('offer', 'ich')">${T('Ich-Variante')}</button>
                <button type="button" class="btn btn-secondary btn-sm" id="set-intro-offer-none" onclick="applySettingsIntroPreset('offer', 'none')">${T('Kein Einleitungstext')}</button>
              </div>
            </div>
            <textarea id="set-intro-offer" rows="3" maxlength="1000" data-counter="set-intro-offer-count" placeholder="${T('Leer lassen für Angebote ohne Anrede / Einleitungstext')}">${esc(resolveDocumentIntroText('offer', undefined, comp))}</textarea>
              <div class="settings-text-meta"><span>${T('Erscheint im Layout DIN 5008 Klassisch.')}</span><span id="set-intro-offer-count" class="char-count" aria-hidden="true"></span></div>
            </div>`}
            <div class="form-group">
              <label for="set-closing-${kind}">${T('Schlusstext (am Ende)')}</label>
              <textarea id="set-closing-${kind}" rows="3" maxlength="1000" data-counter="set-closing-${kind}-count" placeholder="${esc(DT(CLOSING_PRESETS[kind]))}">${esc(kind === 'offer' ? (comp.closing_text_offer || '') : (comp.closing_text_invoice || ''))}</textarea>
              <div class="settings-text-meta">
                <span>
                  <button type="button" class="link-button" data-closing-suggest="${kind}" onclick="setSettingsClosingText('${kind}', true)">${T('Vorschlag einsetzen')}</button>
                  <button type="button" class="link-button muted" data-closing-clear="${kind}" onclick="setSettingsClosingText('${kind}', false)">${T('Text leeren')}</button>
                </span>
                <span id="set-closing-${kind}-count" class="char-count" aria-hidden="true"></span>
              </div>
            </div>
          </div>`).join('')}
        </div>
        <div class="card" id="settings-payment-card">
          <div class="card-title">${icon('euro') + T('Zahlung')}</div>
          <div class="form-grid">
            <div class="form-group">
              <label for="set-payment-days">${T('Zahlungsziel in Tagen')}</label>
              <input type="number" id="set-payment-days" min="0" max="365" step="1" inputmode="numeric" value="${RechlyDocStyle.companyPaymentDays(comp)}" aria-describedby="set-payment-days-hint">
              <small id="set-payment-days-hint" class="settings-field-hint">${T('Für das Fälligkeitsdatum neuer Rechnungen. Ein Standardtext daneben wird automatisch angepasst.')}</small>
            </div>
            <div class="form-group">
              <label for="set-payment-terms">${T('Zahlungsbedingungen (Standard)')}</label>
              <textarea id="set-payment-terms" rows="2" maxlength="500">${esc(comp.payment_terms_default ?? '')}</textarea>
              <small class="settings-field-hint">${T('Steht auf jeder neuen Rechnung. In der Rechnung selbst können Sie den Text noch ändern.')}</small>
            </div>
          </div>
          <div class="settings-subsection">
            <div class="settings-subtitle">${T('Zahlungs-QR-Code (optional)')}</div>
            <label><input type="checkbox" id="set-payment-qr" ${comp.show_payment_qr ? 'checked' : ''}> ${T('GiroCode auf unbezahlten Rechnungen anzeigen')}</label>
          <p style="font-size:13px;color:#64748b;margin-top:10px">${T('Kunden können die Überweisung in ihrer Banking-App vorausfüllen. Benötigt eine gültige IBAN und den Kontoinhaber als Firmenname. Die Erstellung erfolgt vollständig lokal; Angebote und bezahlte Rechnungen erhalten keinen Code.')}</p>
          </div>
        </div>
        <!-- Invoice Numbering Sequence & Format -->
        <div class="card" style="border: 1px solid #bfdbfe;">
          <div class="card-title">${icon('hash') + T('Rechnungsnummernkreis & Format')}</div>
          <p style="font-size:13px; color:#475569; margin-bottom:14px;">
            ${T('Fortlaufende, einmalige Rechnungsnummern (§ 14 UStG). Passen Sie das Präfix, Datums-Platzhalter und den Zähler an.')}
          </p>
          <div class="form-grid">
            <div class="form-group">
              <label>${T('Nummern-Muster (Format-Muster)')}</label>
              <input type="text" id="set-invoice-pattern" value="${esc(comp.invoice_number_pattern || comp.invoice_number_prefix || 'RE-{YYYY}-{###}')}" placeholder="RE-{YYYY}-{###}" oninput="updateSettingsPatternPreview()">
              <small style="font-size:11px; color:#64748b; margin-top:4px; display:block;">
                ${T('Mögliche Platzhalter:')} <code>{YYYY}</code> ${T('(Jahr 4-stellig),')} <code>{YY}</code> ${T('(Jahr 2-stellig),')} <code>{MM}</code> ${T('(Monat),')} <code>{DD}</code> ${T('(Tag),')} <code>{###}</code> ${T('(3-stelliger Zähler),')} <code>{####}</code> ${T('(4-stelliger Zähler).')}
              </small>
            </div>
            <div class="form-group">
              <label>${T('Nächste Zählernummer')}</label>
              <input type="number" id="set-next-invoice-num" min="1" step="1" value="${comp.next_invoice_number || comp.nextInvoiceNumber || 1}" oninput="updateSettingsPatternPreview()">
              <small style="font-size:11px; color:#64748b; margin-top:4px; display:block;">
                ${T('Zählerwert für die nächste neu erstellte Rechnung.')}
              </small>
            </div>
          </div>
          <div style="background:#eff6ff; border:1px solid #93c5fd; border-radius:6px; padding:10px 14px; margin-top:10px; display:flex; align-items:center; justify-content:space-between;">
            <span style="font-size:13px; color:#1e40af; font-weight:600;">${T('Vorschau der nächsten Rechnungsnummer:')}</span>
            <code id="settings-pattern-preview" style="font-size:14px; font-weight:700; color:#1e3a8a;">RE-${new Date().getFullYear()}-001</code>
          </div>
        </div>
        <div class="card" style="border: 1px solid #bfdbfe;">
          <div class="card-title">${icon('users') + T('Kundennummern')}</div>
          <p style="font-size:13px; color:#475569; margin-bottom:14px;">
            ${T('Neue Kunden bekommen die nächste freie Nummer vorgeschlagen; Sie können sie überschreiben oder leeren. Ohne Format vergibt Rechly keine Nummern.')}
          </p>
          <div class="form-grid">
            <div class="form-group">
              <label for="set-customer-pattern">${T('Format der Kundennummern')}</label>
              <input type="text" id="set-customer-pattern" maxlength="40" value="${esc(comp.customer_number_pattern || '')}" placeholder="K-{####}" oninput="updateCustomerNumberPreview()">
              <small class="settings-field-hint">${T('Zum Beispiel K-{####} oder {NR}. Es gelten dieselben Platzhalter wie bei Rechnungsnummern.')}</small>
            </div>
            <div class="form-group">
              <label for="set-next-customer-num">${T('Nächste Zählernummer')}</label>
              <input type="number" id="set-next-customer-num" min="1" step="1" value="${esc(comp.next_customer_number || 1)}" oninput="updateCustomerNumberPreview()">
              <small class="settings-field-hint" id="settings-customer-preview" role="status"></small>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" onclick="assignCustomerNumbers()">${T('Kunden ohne Nummer nummerieren')}</button>
        </div>
            </div>
            <aside class="card settings-preview" aria-label="${T('Vorschau')}">
              <div class="settings-preview-head">
                <div class="settings-preview-title">${T('Vorschau')}</div>
                <div class="filter-tabs" role="group" aria-label="${T('Dokumentart der Vorschau')}">
                  <button type="button" class="filter-tab ${settingsTextKind === 'invoice' ? 'selected' : ''}" aria-pressed="${settingsTextKind === 'invoice'}" data-text-kind="invoice" onclick="setSettingsTextKind('invoice')">${T('Rechnung')}</button>
                  <button type="button" class="filter-tab ${settingsTextKind === 'offer' ? 'selected' : ''}" aria-pressed="${settingsTextKind === 'offer'}" data-text-kind="offer" onclick="setSettingsTextKind('offer')">${T('Angebot')}</button>
                </div>
              </div>
              <div class="settings-preview-hint">${T('Beispiel mit Musterdaten und Ihren aktuellen Eingaben, auch vor dem Speichern.')}</div>
              <div class="settings-preview-frame" id="settings-preview-frame" aria-hidden="true">
                <div class="settings-preview-scaler" id="settings-preview-scaler"></div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm settings-preview-large" onclick="openSettingsPreviewLarge()">${T('Größer anzeigen')}</button>
            </aside>
          </div>
        </section>

        <section class="settings-panel" id="settings-panel-ai" role="tabpanel" aria-labelledby="settings-tab-ai" data-settings-tab="ai" ${settingsTab === 'ai' ? '' : 'hidden'}>
        <!-- AI Engine Configuration Card -->
        <div class="card" style="border: 1px solid #bfdbfe;">
          <div class="card-title">${icon('cpu') + T('KI-Modell & Anbieter wählen')}</div>
          <p style="font-size:13px; color:#475569; margin-bottom:16px;">
            ${T('Wählen Sie, welche künstliche Intelligenz für')} <b>${T('Text-zu-Rechnung')}</b> ${T('und Beleg-Assistenten genutzt wird.')}
          </p>

          <div class="ai-tabs">
            <button class="ai-tab-btn ${activeProvider === 'ollama' ? 'active' : ''}" onclick="selectAiTab('ollama')">
              ${icon('monitor') + T('Ollama (Lokal & Kostenlos)')}
            </button>
            <button class="ai-tab-btn ${activeProvider === 'openai' ? 'active' : ''}" onclick="selectAiTab('openai')">
              ${icon('zap') + T('OpenAI Cloud')}
            </button>
            <button class="ai-tab-btn ${activeProvider === 'anthropic' ? 'active' : ''}" onclick="selectAiTab('anthropic')">
              ${icon('cpu') + T('Anthropic Claude Cloud')}
            </button>
          </div>

          <!-- Tab Content: Ollama (Local Multi-Tier Model Family) -->
          <div id="ai-tab-content-ollama" style="display: ${activeProvider === 'ollama' ? 'block' : 'none'};">
            <!-- Hardware Detection Banner -->
            <div id="settings-hw-banner" class="hw-banner">
              ${icon('monitor')}<span>${T('Lade Systemhardware & Empfehlung…')}</span>
            </div>

            <!-- Model Tiers Comparison Section -->
            <div id="ai-model-selector" style="margin-bottom: 20px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h4 style="font-size:14px; font-weight:700; color:var(--text);">${T('Rechly-Modell')}</h4>
                <button class="btn btn-secondary btn-sm" onclick="loadSettingsOllamaInfo()">${icon('refresh') + T('Status aktualisieren')}</button>
              </div>
              <div id="settings-tiers-container">
                <p style="font-size:12px; color:var(--text-muted);">${T('Prüfe installierte Ollama-Modelle…')}</p>
              </div>
            </div>

            <!-- Host & Connection Settings -->
            <div class="card" style="background:#f8fafc; border:1px solid var(--border); padding:14px; margin-bottom:14px;">
              <div style="font-weight:600; font-size:13px; margin-bottom:8px;">${T('Ollama Verbindungseinstellungen')}</div>
              <div class="form-grid">
                <div class="form-group">
                  <label>${T('Ollama Host URL')}</label>
                  <input type="text" id="ai-ollama-host" value="${esc(ai.ollama_host || 'http://localhost:11434')}">
                </div>
                <div class="form-group">
                  <label>${T('Aktiver Modell-Identifier (Ollama)')}</label>
                  <input type="text" id="ai-ollama-model" value="${esc(ai.ollama_model || 'jonprompter/rechly-v6-2b')}">
                </div>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                <button class="btn btn-secondary btn-sm" onclick="testOllama()">${icon('refresh') + T('Verbindung prüfen')}</button>
                <div id="ollama-test-result" style="font-size:12px;"></div>
              </div>
            </div>
          </div>

          <!-- Tab Content: OpenAI -->
          <div id="ai-tab-content-openai" style="display: ${activeProvider === 'openai' ? 'block' : 'none'};">
            <div class="form-grid">
              <div class="form-group" style="grid-column: span 2;">
                <label>${T('OpenAI API Key (sk-...)')}</label>
                <div style="display:flex; gap:8px;">
                  <input type="password" id="ai-openai-key" value="${ai.openai_key || ''}" placeholder="sk-proj-..." style="flex:1;">
                  <button class="btn btn-secondary btn-sm" onclick="togglePasswordVisibility('ai-openai-key')" aria-label="${T('Schlüssel anzeigen')}" title="${T('Schlüssel anzeigen')}">${icon('eye')}</button>
                  <button class="btn btn-secondary btn-sm" onclick="testOpenAi()">${T('Verbindung testen')}</button>
                </div>
              </div>
              <div class="form-group">
                <label>${T('Modell')}</label>
                <select id="ai-openai-model">
                  <option value="gpt-4o-mini" ${ai.openai_model === 'gpt-4o-mini' ? 'selected' : ''}>${T('gpt-4o-mini (Empfohlen - Schnell & Günstig)')}</option>
                  <option value="gpt-4o" ${ai.openai_model === 'gpt-4o' ? 'selected' : ''}>${T('gpt-4o (Maximale Intelligenz)')}</option>
                  <option value="o3-mini" ${ai.openai_model === 'o3-mini' ? 'selected' : ''}>${T('o3-mini (Reasoning)')}</option>
                </select>
              </div>
            </div>
            <div id="openai-test-result" style="font-size:12px; margin-top:6px;"></div>
            <p style="font-size:11px; color:#64748b; margin-top:8px;">
              ${T('Ihr API-Schlüssel wird mit dem sicheren Betriebssystemspeicher geschützt und nur für Anfragen an OpenAI verwendet.')}
            </p>
          </div>

          <!-- Tab Content: Anthropic Claude -->
          <div id="ai-tab-content-anthropic" style="display: ${activeProvider === 'anthropic' ? 'block' : 'none'};">
            <div class="form-grid">
              <div class="form-group" style="grid-column: span 2;">
                <label>${T('Anthropic API Key (sk-ant-...)')}</label>
                <div style="display:flex; gap:8px;">
                  <input type="password" id="ai-anthropic-key" value="${ai.anthropic_key || ''}" placeholder="sk-ant-api03-..." style="flex:1;">
                  <button class="btn btn-secondary btn-sm" onclick="togglePasswordVisibility('ai-anthropic-key')" aria-label="${T('Schlüssel anzeigen')}" title="${T('Schlüssel anzeigen')}">${icon('eye')}</button>
                  <button class="btn btn-secondary btn-sm" onclick="testAnthropic()">${T('Verbindung testen')}</button>
                </div>
              </div>
              <div class="form-group">
                <label>${T('Modell')}</label>
                <select id="ai-anthropic-model">
                  <option value="claude-3-5-sonnet-20241022" ${ai.anthropic_model === 'claude-3-5-sonnet-20241022' ? 'selected' : ''}>${T('Claude 3.5 Sonnet (Höchste Text-Präzision)')}</option>
                  <option value="claude-3-5-haiku-20241022" ${ai.anthropic_model === 'claude-3-5-haiku-20241022' ? 'selected' : ''}>${T('Claude 3.5 Haiku (Ultraschnell)')}</option>
                </select>
              </div>
            </div>
            <div id="anthropic-test-result" style="font-size:12px; margin-top:6px;"></div>
            <p style="font-size:11px; color:#64748b; margin-top:8px;">
              ${T('Ihr API-Schlüssel wird mit dem sicheren Betriebssystemspeicher geschützt und nur für Anfragen an Anthropic verwendet.')}
            </p>
          </div>
        </div>
        </section>

        <section class="settings-panel" id="settings-panel-data" role="tabpanel" aria-labelledby="settings-tab-data" data-settings-tab="data" ${settingsTab === 'data' ? '' : 'hidden'}>
        <!-- Language Card -->
        <div class="card" id="settings-language-card">
          <div class="card-title">${icon('globe')}${T('Sprache')} / Language</div>
          <p style="font-size:13px; color:#475569; margin-bottom:12px;">${T('Die App-Sprache gilt für Menüs, Ansichten und Meldungen. Die Dokumentsprache gilt für gedruckte Rechnungen, Angebote und Gutschriften sowie deren PDF. XRechnung- und ZUGFeRD-XML-Daten bleiben unverändert.')}</p>
          <div class="form-grid">
            <div class="form-group">
              <label for="set-ui-language">${T('App-Sprache')}</label>
              <select id="set-ui-language" data-no-dirty onchange="changeUiLanguage(this.value)">${languageOptionsHtml(RechlyI18n.uiLanguage)}</select>
            </div>
            <div class="form-group">
              <label for="set-document-language">${T('Dokumentsprache (PDF)')}</label>
              <select id="set-document-language" data-no-dirty onchange="setDocumentLanguage(this.value)">${languageOptionsHtml(RechlyI18n.documentLanguage)}</select>
            </div>
          </div>
        </div>
        <!-- Move to Rechly: Web <-> Desktop Backup & Competitor Migration -->
        <div class="card" style="border: 1px solid #c7d2fe; background: linear-gradient(135deg, #eef2ff 0%, #ffffff 100%);">
          <div class="card-title">${icon('refresh') + T('Daten-Umzug & Komplett-Backup (Web ⇄ Desktop)')}</div>
          <p style="font-size:13px; color:#475569; margin-bottom:14px;">
            ${T('Importieren Sie Kunden, Produkte, Rechnungen und Ausgaben aus')} <b>${T('Lexware Office, sevdesk, FastBill, DATEV, XRechnung/ZUGFeRD')}</b> ${T('oder ziehen Sie mit einem Klick zwischen')} <b>${T('Rechly Cloud (Web)')}</b> ${T('und')} <b>Rechly Desktop</b> ${T('um.')}
          </p>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button class="btn btn-primary" onclick="showView('migration')">${icon('refresh') + T('Daten-Umzug & Import-Assistent öffnen')}</button>
            <button class="btn btn-secondary" onclick="exportFullRechlyBackupJson()">${icon('download') + T('Komplett-Backup herunterladen (.json)')}</button>
          </div>
        </div>
        <!-- Database Backup & Restore -->
        <div class="card">
          <div class="card-title">${icon('save') + T('Lokale Daten & Sicherungen')}</div>
          <p style="font-size:13px; color:#64748b; margin-bottom:16px;">
            ${T('Ihre Geschäftsdaten liegen in einer lokalen SQLite-Datenbank. Exportieren Sie regelmäßig eine passwortverschlüsselte Sicherung auf ein separates Laufwerk.')}
          </p>
          <div id="storage-status" role="status"></div>
          <div style="display:flex; gap:12px;">
            <button class="btn btn-secondary" onclick="StorageUI.exportBackup()">${icon('download') + T('Tresor-Backup exportieren…')}</button>
            <button class="btn btn-secondary" onclick="importBackup()">${icon('upload') + T('Tresor aus Datei wiederherstellen…')}</button>
          </div>
        </div>
        </section>
        </div>

        <div class="settings-savebar">
          <span class="settings-dirty-hint" id="settings-dirty-hint" role="status" hidden>${T('Nicht gespeicherte Änderungen')}</span>
          <button class="btn btn-primary" id="settings-save-btn" onclick="saveSettings()">${T('Speichern')}</button>
        </div>
      `;
      const body = document.getElementById('settings-body');
      body.addEventListener('input', onSettingsEdited);
      body.addEventListener('change', onSettingsEdited);
      updateSettingsTextCounters();
      setTimeout(loadSettingsOllamaInfo, 0);
      setTimeout(updateSettingsPatternPreview, 0);
      setTimeout(updateCustomerNumberPreview, 0);
      setTimeout(renderSettingsPreview, 0);
    }

    function updateSettingsPatternPreview() {
      const pattern = document.getElementById('set-invoice-pattern')?.value || 'RE-{YYYY}-{###}';
      const counter = parseInt(document.getElementById('set-next-invoice-num')?.value, 10) || 1;
      const preview = formatInvoiceNumberString(pattern, counter, new Date());
      const el = document.getElementById('settings-pattern-preview');
      if (el) el.innerText = preview;
    }

    function updateCustomerNumberPreview() {
      const el = document.getElementById('settings-customer-preview');
      if (!el) return;
      const pattern = document.getElementById('set-customer-pattern').value.trim();
      const counter = parseInt(document.getElementById('set-next-customer-num').value, 10) || 1;
      el.textContent = pattern
        ? T('Beispiel: {0}. Ist die Nummer vergeben, gilt die nächste freie.', [formatInvoiceNumberString(pattern, counter, new Date())])
        : T('Automatische Kundennummern sind ausgeschaltet.');
    }

    /** Numbers existing clients, only on this request and only those without a number. */
    async function assignCustomerNumbers() {
      if (settingsDirty) return showToast(T('Bitte speichern Sie zuerst die Einstellungen.'), 'warning');
      if (!currentStore.company?.customer_number_pattern) return showToast(T('Bitte legen Sie zuerst ein Format für Kundennummern fest.'), 'warning');
      const missing = (currentStore.clients || []).filter(c => !c.customer_number).length;
      if (!missing) return showToast(T('Alle Kunden haben bereits eine Nummer.'));
      if (!confirm(T('{0} Kunden ohne Nummer jetzt nummerieren? Vorhandene Nummern bleiben. Die neuen Nummern stehen danach auf Ihren Dokumenten.', [missing]))) return;
      try {
        const count = await window.rechly.assignCustomerNumbers();
        currentStore = await window.rechly.getStore();
        showToast(T('{0} Kundennummern vergeben', [count]));
        showView('settings');
      } catch (err) { showToast(err?.message || T('Kundennummern konnten nicht vergeben werden.'), 'error'); }
    }

    // ─── Settings: tabs, unsaved changes, document design and live preview ───
    function selectSettingsTab(tab, focusTab = false) {
      if (!SETTINGS_TABS.some(([id]) => id === tab)) return;
      settingsTab = tab;
      document.querySelectorAll('.settings-tabs [role="tab"]').forEach(btn => {
        const active = btn.id === `settings-tab-${tab}`;
        btn.classList.toggle('selected', active);
        btn.setAttribute('aria-selected', String(active));
        btn.tabIndex = active ? 0 : -1;
        if (active && focusTab) btn.focus();
      });
      document.querySelectorAll('.settings-panel').forEach(panel => {
        panel.hidden = panel.dataset.settingsTab !== tab;
      });
      if (tab === 'design') renderSettingsPreview();
      if (tab === 'ai') loadSettingsOllamaInfo();
    }

    /** Arrow keys, Home and End move between the settings tabs (WAI-ARIA tabs pattern). */
    function onSettingsTabKey(event) {
      const ids = SETTINGS_TABS.map(([id]) => id);
      const index = ids.indexOf(settingsTab);
      const next = event.key === 'ArrowRight' ? ids[(index + 1) % ids.length]
        : event.key === 'ArrowLeft' ? ids[(index - 1 + ids.length) % ids.length]
        : event.key === 'Home' ? ids[0]
        : event.key === 'End' ? ids[ids.length - 1] : null;
      if (!next) return;
      event.preventDefault();
      selectSettingsTab(next, true);
    }

    function setSettingsDirty(dirty) {
      settingsDirty = dirty;
      const hint = document.getElementById('settings-dirty-hint');
      if (hint) hint.hidden = !dirty;
    }

    /** Every edit in the settings: mark unsaved, keep dependent fields in step, refresh the preview. */
    function onSettingsEdited(event) {
      const target = event?.target;
      if (target?.closest?.('[data-no-dirty]') || target?.id === 'settings-logo-input') return;
      if (target?.name === 'set-accent' || target?.id === 'set-accent-picker' || target?.id === 'set-accent-hex') onSettingsAccentInput(target);
      if (target?.id === 'set-payment-days') onSettingsPaymentDaysInput(target);
      if (target?.dataset?.counter) updateSettingsTextCounters();
      setSettingsDirty(true);
      scheduleSettingsPreview();
    }

    function updateSettingsTextCounters() {
      const fmt = new Intl.NumberFormat(RechlyI18n.uiLanguage === 'en' ? 'en-GB' : 'de-DE');
      document.querySelectorAll('#settings-body textarea[data-counter]').forEach(el => {
        const counter = document.getElementById(el.dataset.counter);
        if (counter) counter.textContent = `${fmt.format(el.value.length)} / ${fmt.format(Number(el.maxLength) || 1000)}`;
      });
      // Closing texts: offer the suggestion while empty, "Text leeren" once there is text.
      for (const kind of ['invoice', 'offer']) {
        const filled = Boolean(document.getElementById(`set-closing-${kind}`)?.value.trim());
        const suggest = document.querySelector(`[data-closing-suggest="${kind}"]`);
        const clear = document.querySelector(`[data-closing-clear="${kind}"]`);
        if (suggest) suggest.hidden = filled;
        if (clear) clear.hidden = !filled;
      }
    }

    /** Rechnung / Angebot switch: shows that kind's texts and previews that kind. */
    function setSettingsTextKind(kind) {
      settingsTextKind = kind === 'offer' ? 'offer' : 'invoice';
      document.querySelectorAll('#settings-body [data-text-kind]').forEach(btn => {
        const active = btn.dataset.textKind === settingsTextKind;
        btn.classList.toggle('selected', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      document.querySelectorAll('#settings-body .settings-texts').forEach(group => {
        group.hidden = group.dataset.kind !== settingsTextKind;
      });
      renderSettingsPreview();
    }

    function setSettingsClosingText(kind, useSuggestion) {
      const el = document.getElementById(`set-closing-${kind === 'offer' ? 'offer' : 'invoice'}`);
      if (!el) return;
      el.value = useSuggestion ? DT(CLOSING_PRESETS[kind === 'offer' ? 'offer' : 'invoice']) : '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
    }

    /** The accent colour currently chosen in the form (preset or own colour), lower-case #rrggbb or the raw text. */
    function settingsAccentValue() {
      const choice = document.querySelector('input[name="set-accent"]:checked')?.value;
      if (!choice) return currentStore.company?.accent_color || RechlyDocStyle.DEFAULT_ACCENT_COLOR;
      if (choice !== 'custom') return choice;
      return (document.getElementById('set-accent-hex')?.value || '').trim().toLowerCase();
    }

    function onSettingsAccentInput(target) {
      const hexInput = document.getElementById('set-accent-hex');
      const picker = document.getElementById('set-accent-picker');
      const customRadio = document.querySelector('input[name="set-accent"][value="custom"]');
      if (target.id === 'set-accent-picker' && hexInput) {
        hexInput.value = picker.value;
        if (customRadio) customRadio.checked = true;
      } else if (target.id === 'set-accent-hex') {
        if (customRadio) customRadio.checked = true;
        const hex = RechlyDocStyle.normalizeHexColor(hexInput.value.startsWith('#') ? hexInput.value : `#${hexInput.value}`);
        if (hex && picker) picker.value = hex;
      } else if (target.name === 'set-accent' && target.value !== 'custom' && hexInput && picker) {
        hexInput.value = target.value;
        picker.value = target.value;
      }
      const custom = document.querySelector('input[name="set-accent"]:checked')?.value === 'custom';
      const row = document.getElementById('set-accent-custom-row');
      if (row) row.hidden = !custom;
      const dot = document.getElementById('set-accent-custom-dot');
      const valid = RechlyDocStyle.normalizeHexColor(settingsAccentValue());
      if (dot && valid) dot.style.setProperty('--swatch', valid);
      showSettingsAccentError();
    }

    /** Error text for the chosen accent colour, or '' when it can be printed. */
    function settingsAccentError() {
      const raw = settingsAccentValue();
      const value = raw && !raw.startsWith('#') ? `#${raw}` : raw;
      if (!RechlyDocStyle.normalizeHexColor(value)) return T('Bitte eine Farbe im Format #RRGGBB wählen.');
      if (!RechlyDocStyle.isReadableAccent(value)) return T('Diese Farbe ist auf weißem Papier zu hell. Bitte eine dunklere Farbe wählen.');
      return '';
    }

    function showSettingsAccentError() {
      const el = document.getElementById('set-accent-error');
      if (!el) return;
      const message = settingsAccentError();
      el.textContent = message;
      el.hidden = !message;
      document.getElementById('set-accent-hex')?.setAttribute('aria-invalid', String(Boolean(message)));
    }

    /** Typing a number of days rewrites the payment terms text, as long as it is still a standard sentence. */
    function onSettingsPaymentDaysInput(input) {
      const days = RechlyDocStyle.normalizePaymentDays(input.value);
      input.setAttribute('aria-invalid', String(days === null));
      if (days === null) return;
      const terms = document.getElementById('set-payment-terms');
      if (terms && RechlyDocStyle.isStandardPaymentTerms(terms.value)) {
        terms.value = RechlyDocStyle.standardPaymentTerms(days);
      }
    }

    /** Company record as the settings form currently shows it (unsaved edits included). */
    function collectSettingsCompany() {
      const value = id => document.getElementById(id)?.value;
      const text = id => (value(id) ?? '').replace(/\r\n?/g, '\n').trim();
      const base = currentStore.company || {};
      const accentRaw = settingsAccentValue();
      const accent = RechlyDocStyle.normalizeHexColor(accentRaw && !accentRaw.startsWith('#') ? `#${accentRaw}` : accentRaw);
      const days = RechlyDocStyle.normalizePaymentDays(value('set-payment-days'));
      const comp = {
        ...base,
        name: value('set-name') ?? base.name,
        legal_form: value('set-legal') ?? base.legal_form,
        managing_directors: value('set-directors')?.trim() ?? base.managing_directors ?? '',
        register_court: value('set-register-court')?.trim() ?? base.register_court ?? '',
        commercial_register_number: value('set-register-number')?.trim() ?? base.commercial_register_number ?? '',
        address_line1: value('set-addr') ?? base.address_line1,
        postal_code: value('set-plz') ?? base.postal_code,
        city: value('set-city') ?? base.city,
        country: value('set-country')?.trim() || base.country || 'DE',
        email: value('set-email')?.trim() || base.email || '',
        phone: value('set-phone')?.trim() || base.phone || '',
        fax: value('set-fax')?.trim() ?? base.fax ?? '',
        website: value('set-website')?.trim() ?? base.website ?? '',
        vat_id: value('set-vat') ?? base.vat_id,
        tax_number: value('set-tax') ?? base.tax_number,
        bank_iban: value('set-iban') ?? base.bank_iban,
        bank_bic: value('set-bic') ?? base.bank_bic,
        bank_name: value('set-bank') ?? base.bank_name,
        bank2_iban: value('set-iban2')?.trim() ?? base.bank2_iban ?? '',
        bank2_bic: value('set-bic2')?.trim() ?? base.bank2_bic ?? '',
        bank2_name: value('set-bank2')?.trim() ?? base.bank2_name ?? '',
        is_small_business: document.getElementById('set-smallbiz')?.checked ?? Boolean(base.is_small_business),
        show_payment_qr: document.getElementById('set-payment-qr')?.checked ?? Boolean(base.show_payment_qr),
        show_rechly_credit: document.getElementById('set-rechly-credit')?.checked ?? base.show_rechly_credit !== false,
        invoice_number_pattern: value('set-invoice-pattern')?.trim() || 'RE-{YYYY}-{###}',
        next_invoice_number: parseInt(value('set-next-invoice-num'), 10) || 1,
        nextInvoiceNumber: parseInt(value('set-next-invoice-num'), 10) || 1,
        customer_number_pattern: value('set-customer-pattern')?.trim() ?? base.customer_number_pattern ?? '',
        next_customer_number: parseInt(value('set-next-customer-num'), 10) || base.next_customer_number || 1,
        invoice_template: document.querySelector('input[name="set-tpl"]:checked')?.value || base.invoice_template || 'classic',
        intro_text_invoice: text('set-intro-invoice'),
        intro_text_offer: text('set-intro-offer'),
        closing_text_invoice: text('set-closing-invoice'),
        closing_text_offer: text('set-closing-offer'),
        accent_color: accent && accent !== RechlyDocStyle.DEFAULT_ACCENT_COLOR ? accent : undefined,
        payment_days: days ?? base.payment_days,
        payment_terms_default: text('set-payment-terms') || RechlyDocStyle.standardPaymentTerms(days ?? RechlyDocStyle.companyPaymentDays(base)),
        logo_size: value('set-logo-size') || base.logo_size || 'medium',
        logo_base64: currentSettingsLogo || undefined,
        pdf_font_size: value('set-pdf-font-size') || base.pdf_font_size || 'normal',
        show_return_address_line: document.getElementById('set-return-address')?.checked ?? base.show_return_address_line !== false,
      };
      if (!comp.customer_number_pattern && base.next_customer_number === undefined) delete comp.next_customer_number;
      for (const key of ['managing_directors', 'register_court', 'commercial_register_number', 'customer_number_pattern']) if (!comp[key]) delete comp[key];
      if (comp.pdf_font_size !== 'compact' && comp.pdf_font_size !== 'large') delete comp.pdf_font_size;
      if (comp.show_return_address_line !== false) delete comp.show_return_address_line;
      if (!comp.accent_color) delete comp.accent_color;
      if (!currentSettingsLogo) delete comp.logo_base64;
      if (comp.payment_days === undefined) delete comp.payment_days;
      return comp;
    }

    /** First invalid settings field as { id, message }, or null. */
    function settingsValidationError(comp) {
      if (comp.bank2_iban && !isValidIban(comp.bank2_iban)) {
        return { id: 'set-iban2', message: T('Die IBAN der zweiten Bankverbindung ist ungültig (Prüfsumme stimmt nicht).') };
      }
      if (!comp.bank2_iban && (comp.bank2_bic || comp.bank2_name)) {
        return { id: 'set-iban2', message: T('Bitte für die zweite Bankverbindung auch die IBAN angeben.') };
      }
      const accentError = settingsAccentError();
      if (accentError) return { id: 'set-accent-hex', message: accentError };
      if (RechlyDocStyle.normalizePaymentDays(document.getElementById('set-payment-days')?.value) === null) {
        return { id: 'set-payment-days', message: T('Zahlungsziel: Bitte eine ganze Zahl von 0 bis {0} Tagen eingeben.', [RechlyDocStyle.PAYMENT_DAYS_MAX]) };
      }
      return null;
    }

    /** Opens the tab that holds the field, then scrolls to and focuses it. */
    function focusSettingsField(id) {
      const el = document.getElementById(id);
      if (!el) return;
      const panel = el.closest('[data-settings-tab]');
      if (panel && panel.hidden) selectSettingsTab(panel.dataset.settingsTab);
      if (el.closest('.accent-custom-row')?.hidden) el.closest('.accent-custom-row').hidden = false;
      el.scrollIntoView({ block: 'center' });
      el.focus();
    }

    function scheduleSettingsPreview() {
      clearTimeout(settingsPreviewTimer);
      settingsPreviewTimer = setTimeout(renderSettingsPreview, 120);
    }

    /** Sample invoice or offer for the preview (demo data only), dated today with the chosen payment term. */
    function settingsSampleDocument(kind, comp) {
      const today = localToday();
      const vat = comp.is_small_business ? 0 : 19;
      const items = [
        { description: DT('Beratung und Konzeption'), quantity: 6, unit_of_measure: 'Stunde', price: 95, tax_rate_percent: vat },
        { description: DT('Gestaltung Geschäftsausstattung'), quantity: 1, unit_of_measure: 'Pauschal', price: 480, tax_rate_percent: vat },
      ];
      const subtotal = 1050;
      const totalVat = Math.round(subtotal * vat) / 100;
      const terms = comp.payment_terms_default;
      return {
        id: 'settings-preview',
        invoice_number: kind === 'offer' ? 'AN-' + today.slice(0, 4) + '-001' : formatInvoiceNumberString(comp.invoice_number_pattern || 'RE-{YYYY}-{###}', comp.next_invoice_number || 1, new Date()),
        client_id: 'settings-preview-client',
        issue_date: today,
        due_date: kind === 'offer' ? RechlyDocStyle.addIsoDays(today, 30) : RechlyDocStyle.addIsoDays(today, RechlyDocStyle.companyPaymentDays(comp)),
        status: 'sent',
        items,
        subtotal,
        total_vat: totalVat,
        total_gross: subtotal + totalVat,
        payment_terms: terms,
      };
    }

    /** HTML of the sample document with the given (unsaved) company settings, in the real template. */
    function settingsPreviewHtml(kind) {
      let comp;
      try { comp = collectSettingsCompany(); } catch { comp = { ...(currentStore.company || {}) }; }
      if (!RechlyDocStyle.isReadableAccent(comp.accent_color)) delete comp.accent_color;
      const client = { id: 'settings-preview-client', name: 'Beispielkunde AG', contact_person: 'Erika Mustermann', address_line1: 'Beispielweg 2', postal_code: '54321', city: 'Beispielstadt', country: 'DE' };
      const savedLabels = printLabels;
      const savedKind = activePreviewKind;
      try {
        printLabels = buildPrintLabels()[kind];
        activePreviewKind = kind;
        return buildDocumentTemplateHtml(settingsSampleDocument(kind, comp), comp, client);
      } finally {
        printLabels = savedLabels;
        activePreviewKind = savedKind;
      }
    }

    /** Draws the to-scale preview of an A4 page and fits it into the preview column. */
    function renderSettingsPreview() {
      const frame = document.getElementById('settings-preview-frame');
      const scaler = document.getElementById('settings-preview-scaler');
      if (!frame || !scaler || frame.offsetParent === null) return;
      scaler.innerHTML = `<div class="print-sheet settings-preview-sheet">${settingsPreviewHtml(settingsTextKind)}</div>`;
      fitSettingsPreview();
    }

    function fitSettingsPreview() {
      const frame = document.getElementById('settings-preview-frame');
      const scaler = document.getElementById('settings-preview-scaler');
      if (!frame || !scaler || !scaler.firstElementChild) return;
      scaler.style.transform = 'none';
      const naturalWidth = scaler.firstElementChild.offsetWidth || 840;
      const naturalHeight = scaler.firstElementChild.offsetHeight || 1188;
      const scale = Math.min(1, frame.clientWidth / naturalWidth);
      scaler.style.transform = `scale(${scale})`;
      frame.style.height = `${Math.ceil(naturalHeight * scale)}px`;
    }
    window.addEventListener('resize', () => { if (currentView === 'settings' && settingsTab === 'design') fitSettingsPreview(); });

    /** Large preview in the document viewer (sample data, nothing is saved). */
    function openSettingsPreviewLarge() {
      paymentPreviewVersion++;
      activePreviewInvoiceId = null;
      const sheet = document.getElementById('print-sheet-content');
      sheet.innerHTML = `
        <div class="no-print" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:24px; border-bottom:1px solid #e2e8f0; padding-bottom:16px; gap:10px;">
          <div><b>${T('Vorschau mit Musterdaten')}</b><div style="font-size:12px; color:#64748b;">${T('Noch nicht gespeicherte Einstellungen sind schon enthalten.')}</div></div>
          <button class="btn btn-secondary" onclick="closePrintModal()">${icon('x') + T('Schließen')}</button>
        </div>
        ${settingsPreviewHtml(settingsTextKind)}
      `;
      document.getElementById('print-modal').style.display = 'flex';
    }

    /** Opens the settings on one tab (e.g. from the dashboard backup hint). */
    function openSettingsTab(tab) {
      if (currentView === 'settings') { selectSettingsTab(tab); return; }
      settingsTab = tab;
      showView('settings');
    }

    /** Asks before unsaved settings are thrown away (switching views or reloading for the app language). */
    function confirmDiscardSettings() {
      if (currentView !== 'settings' || !settingsDirty) return true;
      if (!confirm(T('Sie haben Änderungen in den Einstellungen nicht gespeichert. Verwerfen?'))) return false;
      setSettingsDirty(false);
      return true;
    }

    let selectedAiProvider = 'ollama';

    function selectAiTab(provider) {
      if (provider !== selectedAiProvider && currentView === 'settings') setSettingsDirty(true);
      selectedAiProvider = provider;
      document.querySelectorAll('.ai-tab-btn').forEach(b => b.classList.remove('active'));
      const activeBtn = Array.from(document.querySelectorAll('.ai-tab-btn')).find(b => b.getAttribute('onclick')?.includes(`'${provider}'`));
      if (activeBtn) activeBtn.classList.add('active');
      document.getElementById('ai-tab-content-ollama').style.display = provider === 'ollama' ? 'block' : 'none';
      document.getElementById('ai-tab-content-openai').style.display = provider === 'openai' ? 'block' : 'none';
      document.getElementById('ai-tab-content-anthropic').style.display = provider === 'anthropic' ? 'block' : 'none';
      if (provider === 'ollama') loadSettingsOllamaInfo();
    }

    async function loadSettingsOllamaInfo() {
      if (!window.rechly) return;
      const host = document.getElementById('ai-ollama-host')?.value || currentStore.aiSettings?.ollama_host || 'http://localhost:11434';
      const [profile, status] = await Promise.all([
        window.rechly.getSystemProfile(),
        window.rechly.checkOllama(host),
      ]);

      const hwBanner = document.getElementById('settings-hw-banner');
      if (hwBanner && profile) {
        hwBanner.innerHTML = `${icon('monitor') + T('Erkanntes System:')} <b>${esc(profile.cpuModel)}</b> • <b>${T('{0} GB RAM', [profile.totalRamGb])}</b> ${T('• Empfohlen:')} <span class="hw-badge-rec">${icon('star')}${esc(RECHLY_MODEL_FAMILY[profile.recommendedTier]?.name || RECHLY_MODEL_FAMILY[DEFAULT_TIER].name)}</span>`;
      }

      const tiersContainer = document.getElementById('settings-tiers-container');
      if (tiersContainer) {
        const activeTierId = activeTierOf(currentStore.aiSettings);

        tiersContainer.innerHTML = offeredTiers(status.installedTiers, activeTierId).map(tier => {
          const isInstalled = Boolean(status.connected && status.installedTiers?.[tier.id]);
          const isActive = tier.id === activeTierId;
          const isRecommended = profile?.recommendedTier === tier.id;

          let statusBadge = '';
          let actionButtons = '';

          if (isActive) {
            statusBadge = ('<span class="badge" style="background:#dcfce7; color:#15803d; font-weight:700; border:1px solid #86efac;">' + T('Aktiv') + '</span>');
            actionButtons = `
              <button class="btn btn-sm" disabled style="background:#dcfce7; color:#15803d; font-weight:700; border:1px solid #86efac;">${T('Aktives Modell')}</button>
              ${isInstalled ? `<button class="btn btn-secondary btn-sm" style="color:var(--danger); border-color:#fecaca;" onclick="deleteModelTier('${tier.id}')" title="${T('Modell löschen, um Speicherplatz freizugeben')}">${icon('trash') + T('Entfernen')}</button>` : ''}
            `;
          } else if (isInstalled) {
            statusBadge = ('<span class="badge" style="background:#f1f5f9; color:#475569; font-weight:600; border:1px solid #cbd5e1;">' + T('Installiert (Bereit)') + '</span>');
            actionButtons = `
              <button class="btn btn-primary btn-sm" onclick="activateModelTier('${tier.id}')">${icon('zap') + T('1-Klick Aktivieren')}</button>
              <button class="btn btn-secondary btn-sm" style="color:var(--danger); border-color:#fecaca;" onclick="deleteModelTier('${tier.id}')" title="${T('Modell löschen, um Speicherplatz freizugeben')}">${icon('trash') + T('Entfernen')}</button>
            `;
          } else {
            statusBadge = ('<span class="badge" style="background:#fef2f2; color:#b91c1c; font-weight:600; border:1px solid #fecaca;">' + T('Nicht geladen') + '</span>');
            actionButtons = `
              <button class="btn btn-primary btn-sm" ${!status.connected ? `disabled title="${T('Ollama muss laufen')}"` : ''} onclick="downloadModelTier('${tier.id}')">${icon('download') + T('Herunterladen')}</button>
            `;
          }

          return `
            <div class="tier-card ${isActive ? 'selected active-model' : ''}" style="margin-bottom:12px;">
              <div class="tier-card-header">
                <div>
                  <div class="tier-card-title">
                    ${esc(tier.name)}
                    <span class="tier-badge-tag tag-${tier.id.replace('.', '')}">${tier.tag}</span>
                    ${isRecommended ? ('<span class="hw-badge-rec">' + icon('star') + T('Empfohlen') + '</span>') : ''}
                  </div>
                  <div class="tier-badge-highlight">${esc(tier.badge)}</div>
                </div>
                <div>${statusBadge}</div>
              </div>
              <div class="tier-meta">
                <div class="tier-meta-item"><span>${icon('ruler')}<b>${esc(tier.paramSize)}</b></span> • <span>${icon('download') + T('Download:')} <b>${esc(tier.downloadSize)}</b></span> • <span>${icon('cpu')}RAM: <b>${esc(tier.ramRequired)}</b></span></div>
              </div>
              <div class="tier-desc">${esc(tier.description)}</div>
              ${tier.legacy ? '' : `<div class="tier-rec-hw"><b>${T('Empfohlen für:')}</b> ${esc(tier.recommendedFor)}</div>`}
              <div class="tier-actions">
                <div>
                  <a href="${tier.hfUrl}" target="_blank" style="font-size:11px; color:#2563eb; text-decoration:none;">${T('Hugging Face ↗')}</a>
                </div>
                <div style="display:flex; gap:8px; align-items:center;">
                  ${actionButtons}
                </div>
              </div>
              <div id="settings-pull-wrap-${tier.id}" style="display:none; margin-top:8px;" class="tier-pull-progress">
                <div class="tier-pull-label">
                  <span id="settings-pull-status-${tier.id}">${T('Download läuft…')}</span>
                  <span id="settings-pull-pct-${tier.id}">0%</span>
                </div>
                <div class="tier-pull-bar-wrap"><div id="settings-pull-bar-${tier.id}" class="tier-pull-bar"></div></div>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    async function activateModelTier(tierId) {
      const tier = RECHLY_MODEL_FAMILY[tierId];
      if (!tier) return;
      await window.rechly.setActiveTier(tierId);
      currentStore = await window.rechly.getStore();
      const modelInput = document.getElementById('ai-ollama-model');
      if (modelInput) modelInput.value = tier.modelIdentifier;
      updateAiStatusPill();
      showToast(T('{0} ist jetzt aktiv!', [tier.name]));
      await loadSettingsOllamaInfo();
    }

    async function deleteModelTier(tierId) {
      const tier = RECHLY_MODEL_FAMILY[tierId];
      if (!tier) return;
      if (!confirm(T('Möchten Sie {0} wirklich vom Gerät löschen? Der Speicherplatz ({1}) wird freigegeben.', [tier.name, tier.downloadSize]))) {
        return;
      }
      const host = document.getElementById('ai-ollama-host')?.value || currentStore.aiSettings?.ollama_host || 'http://localhost:11434';
      const res = await window.rechly.deleteModel(tier.modelIdentifier);
      if (res.success) {
        showToast(T('{0} wurde erfolgreich gelöscht.', [tier.name]));
        if (currentStore.aiSettings?.selected_tier === tierId) {
          const tiers = await window.rechly.getInstalledTiers();
          const fallback = Object.keys(RECHLY_MODEL_FAMILY).find(id => tiers[id]) || DEFAULT_TIER;
          await window.rechly.setActiveTier(fallback);
          currentStore = await window.rechly.getStore();
          const modelInput = document.getElementById('ai-ollama-model');
          if (modelInput) modelInput.value = RECHLY_MODEL_FAMILY[fallback].modelIdentifier;
          updateAiStatusPill();
        }
        await loadSettingsOllamaInfo();
      } else {
        showToast(T('Fehler beim Löschen: {0}', [res.error]), 'error');
      }
    }

    async function downloadModelTier(tierId) {
      const tier = RECHLY_MODEL_FAMILY[tierId];
      if (!tier) return;
      const wrap = document.getElementById(`settings-pull-wrap-${tierId}`);
      const bar = document.getElementById(`settings-pull-bar-${tierId}`);
      const statusLabel = document.getElementById(`settings-pull-status-${tierId}`);
      const pctLabel = document.getElementById(`settings-pull-pct-${tierId}`);
      if (wrap) wrap.style.display = 'block';

      const unsubscribe = window.rechly.onPullProgress(p => {
        const pct = p.percent ?? (p.total ? Math.round((p.completed || 0) / p.total * 100) : 0);
        if (bar) bar.style.width = `${pct}%`;
        if (pctLabel) pctLabel.innerText = `${pct}%`;
        if (statusLabel) {
          statusLabel.innerText = p.total
            ? `${p.status} – ${formatBytes(p.completed)} / ${formatBytes(p.total)}`
            : p.status;
        }
      });

      const host = document.getElementById('ai-ollama-host')?.value || currentStore.aiSettings?.ollama_host || 'http://localhost:11434';
      const res = await window.rechly.pullModel(host, tier.modelIdentifier);
      unsubscribe();

      if (res.success) {
        await window.rechly.setActiveTier(tierId);
        currentStore = await window.rechly.getStore();
        const modelInput = document.getElementById('ai-ollama-model');
        if (modelInput) modelInput.value = tier.modelIdentifier;
        updateAiStatusPill();
        showToast(T('{0} erfolgreich geladen und aktiviert!', [tier.name]));
      } else {
        showToast(T('Download fehlgeschlagen: {0}', [res.error]), 'error');
      }
      await loadSettingsOllamaInfo();
    }

    function togglePasswordVisibility(inputId) {
      const el = document.getElementById(inputId);
      if (el) el.type = el.type === 'password' ? 'text' : 'password';
    }

    async function testOllama() {
      const host = document.getElementById('ai-ollama-host')?.value || 'http://localhost:11434';
      const out = document.getElementById('ollama-test-result');
      out.innerHTML = icon('clock') + T('Prüfe lokale Ollama-Verbindung...');
      try {
        const res = await window.rechly.checkOllama(host);
        if (res.connected) {
          out.innerHTML = `<span style="color:#15803d; font-weight:600;">${icon('check') + T('Ollama aktiv! Verfügbare Modelle:')} ${(res.models || []).join(', ') || T('keine')}</span>`;
        } else {
          out.innerHTML = `<span style="color:#ef4444; font-weight:600;">${icon('x') + T('Keine Verbindung:')} ${res.error || T('Server offline')}${T('. Führe \'ollama serve\' aus.')}</span>`;
        }
      } catch (err) {
        out.innerHTML = `<span style="color:#ef4444;">${icon('x') + T('Fehler: {0}', [err.message])}</span>`;
      }
    }

    async function testOpenAi() {
      const key = document.getElementById('ai-openai-key')?.value;
      const model = document.getElementById('ai-openai-model')?.value || 'gpt-4o-mini';
      const out = document.getElementById('openai-test-result');
      out.innerHTML = icon('clock') + T('Prüfe OpenAI API-Key...');
      try {
        const res = await window.rechly.testOpenAi(key, model);
        if (res.success) {
          out.innerHTML = ('<span style="color:#15803d; font-weight:600;">' + icon('check') + T('OpenAI Verbindung erfolgreich!') + '</span>');
        } else {
          out.innerHTML = `<span style="color:#ef4444; font-weight:600;">${icon('x') + T('Fehler: {0}', [res.error])}</span>`;
        }
      } catch (err) {
        out.innerHTML = `<span style="color:#ef4444;">${icon('x') + T('Fehler: {0}', [err.message])}</span>`;
      }
    }

    async function testAnthropic() {
      const key = document.getElementById('ai-anthropic-key')?.value;
      const model = document.getElementById('ai-anthropic-model')?.value || 'claude-3-5-sonnet-20241022';
      const out = document.getElementById('anthropic-test-result');
      out.innerHTML = icon('clock') + T('Prüfe Anthropic Claude API-Key...');
      try {
        const res = await window.rechly.testAnthropic(key, model);
        if (res.success) {
          out.innerHTML = ('<span style="color:#15803d; font-weight:600;">' + icon('check') + T('Anthropic Claude Verbindung erfolgreich!') + '</span>');
        } else {
          out.innerHTML = `<span style="color:#ef4444; font-weight:600;">${icon('x') + T('Fehler: {0}', [res.error])}</span>`;
        }
      } catch (err) {
        out.innerHTML = `<span style="color:#ef4444;">${icon('x') + T('Fehler: {0}', [err.message])}</span>`;
      }
    }

    async function saveSettings() {
      try {
        const updatedComp = collectSettingsCompany();
        const invalid = settingsValidationError(updatedComp);
        if (invalid) {
          showToast(invalid.message, 'error');
          focusSettingsField(invalid.id);
          if (invalid.id === 'set-accent-hex') showSettingsAccentError();
          return;
        }
        const sellerGlnVal = document.getElementById('set-seller-gln-value')?.value.trim() || '';
        const sellerGlnScheme = document.getElementById('set-seller-gln-scheme')?.value || '';
        if (sellerGlnVal) {
          try {
            updatedComp.seller_identifier = validatePartyIdentifierInput(sellerGlnVal, sellerGlnScheme);
          } catch (err) {
            showToast(err?.message || T('Verkäuferkennung ungültig.'), 'error');
            focusSettingsField('set-seller-gln-value');
            return;
          }
        } else {
          delete updatedComp.seller_identifier;
        }

        const customModel = document.getElementById('ai-ollama-model')?.value || '';
        const detectedTier = activeTierOf({ ollama_model: customModel });

        const updatedAi = {
          active_provider: selectedAiProvider,
          ollama_host: document.getElementById('ai-ollama-host')?.value || 'http://localhost:11434',
          ollama_model: customModel || RECHLY_MODEL_FAMILY[detectedTier]?.modelIdentifier || 'jonprompter/rechly-v6-2b',
          selected_tier: detectedTier,
          openai_key: document.getElementById('ai-openai-key')?.value || '',
          openai_model: document.getElementById('ai-openai-model')?.value || 'gpt-4o-mini',
          anthropic_key: document.getElementById('ai-anthropic-key')?.value || '',
          anthropic_model: document.getElementById('ai-anthropic-model')?.value || 'claude-3-5-sonnet-20241022',
          featured_model: customModel || 'jonprompter/rechly-v6-2b',
          ollama_url: `https://ollama.com/${customModel || 'jonprompter/rechly-v6-2b'}`,
          hf_url: RECHLY_MODEL_FAMILY[detectedTier]?.hfUrl || 'https://huggingface.co/jonprompter/rechly-v6-2b',
        };

        const isCloud = selectedAiProvider === 'openai' || selectedAiProvider === 'anthropic';
        if (isCloud && currentStore.onboarding && currentStore.onboarding.cloud_ai_opt_in === false) {
          const allow = confirm(T('Cloud-KI erlauben?\n\nBei der KI-Schnellerfassung werden Ihr eingegebener Text und Ihre Kundennamen an den gewählten Anbieter übertragen. Bisher haben Sie nur lokale KI erlaubt.'));
          if (!allow) return;
          await window.rechly.setCloudAiOptIn(true);
        }

        await window.rechly.saveCompany(updatedComp);
        await window.rechly.saveAiSettings(updatedAi);
        currentStore = await window.rechly.getStore();
        setSettingsDirty(false);
        updateSidebarCompany();
        updateAiStatusPill();
        renderSettingsPreview();
        showToast(T('Einstellungen gespeichert.'));
      } catch (err) { showToast(err?.message || T('Einstellungen konnten nicht gespeichert werden.'), 'error'); }
    }

    async function importBackup() {
      const res = await StorageUI.importBackup();
      if (res) {
        currentStore = await window.rechly.getStore();
        updateSidebarCompany();
        updateBadges();
        window.Worklog?.sync(currentStore);
        showToast(T('Tresor erfolgreich wiederhergestellt!'));
        showView('dashboard');
      }
    }

    function showAiSettingsModal() {
      if (currentView === 'settings') {
        selectSettingsTab('ai');
      } else {
        settingsTab = 'ai';
        showView('settings');
        if (currentView !== 'settings') return;
      }
      setTimeout(() => {
        const el = document.getElementById('ai-model-selector') || document.getElementById('ai-tab-content-ollama');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }

    // Modal Helpers
    function openModal(id) {
      if (id === 'modal-client' && !editingClientId) {
        showNewClientModal();
        return;
      }
      if (id === 'modal-product' && !editingProductId) {
        showNewProductModal();
        return;
      }
      if (id === 'modal-expense' && !editingExpenseId) {
        showNewExpenseModal();
        return;
      }
      const el = document.getElementById(id);
      if (el) el.style.display = 'flex';
    }

    function closeModal(id) {
      if (id === 'modal-client') editingClientId = null;
      if (id === 'modal-product') editingProductId = null;
      if (id === 'modal-expense') editingExpenseId = null;
      if (id === 'modal-payment') pendingPayment = null;
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    }

    // ─── Search window (ui/palette.js): every page, action and record in one field ───
    const PALETTE_PAGES = [
      ['dashboard', 'Übersicht', 'home'], ['invoices', 'Rechnungen', 'receipt'], ['offers', 'Angebote', 'file'],
      ['clients', 'Kunden', 'users'], ['products', 'Leistungen & Artikel', 'package'], ['expenses', 'Ausgaben & Belege', 'card'],
      ['business', 'Business Cockpit', 'layout'], ['calendar', 'Mein Kalender', 'calendar'], ['documents', 'Dokumente', 'file'],
      ['projects', 'Projekte', 'folder'], ['tasks', 'Aufgaben', 'tasks'], ['worklog', 'Zeiten & Abrechnung', 'clock'],
      ['reports', 'Projektcontrolling', 'chart'], ['tax', 'Steuerauswertung', 'scale'], ['datev', 'DATEV Export', 'landmark'],
      ['migration', 'Daten-Umzug & Import', 'refresh'], ['tools', 'Offline Rechner', 'ruler'], ['settings', 'Einstellungen & KI', 'settings'],
    ];
    const shortcutLabel = key => (window.rechly?.platform === 'darwin' ? `⌘${key}` : `${T('Strg')}+${key}`);
    function paletteEntries() {
      const clients = currentStore.clients || [];
      const clientName = id => clients.find(c => c.id === id)?.name || T('Unbekannter Kunde');
      const actions = T('Aktionen'), pages = T('Seiten');
      const entries = [
        { group: actions, title: T('Neue Rechnung'), icon: 'plus', hint: shortcutLabel('N'), keywords: 'rechnung erstellen schreiben invoice', run: () => createNewInvoice() },
        { group: actions, title: T('Neues Angebot'), icon: 'plus', keywords: 'angebot kostenvoranschlag erstellen quote', run: () => createNewOffer() },
        { group: actions, title: T('Neuer Kunde'), icon: 'plus', keywords: 'kunde anlegen client customer', run: () => { showView('clients'); showNewClientModal(); } },
        { group: actions, title: T('Beleg erfassen'), icon: 'plus', keywords: 'ausgabe beleg expense', run: () => { showView('expenses'); showNewExpenseModal(); } },
        { group: actions, title: T('Neue Leistung'), icon: 'plus', keywords: 'produkt artikel leistung product', searchOnly: true, run: () => { showView('products'); showNewProductModal(); } },
        { group: actions, title: T('Zeit erfassen'), icon: 'clock', keywords: 'timer stunden zeiterfassung', searchOnly: true, run: () => showView('worklog') },
        { group: actions, title: T('Datensicherung erstellen'), icon: 'save', keywords: 'backup sichern export', searchOnly: true, run: () => openSettingsTab('data') },
        { group: actions, title: T('Rechnungsdesign anpassen'), icon: 'palette', keywords: 'vorlage layout farbe logo design', searchOnly: true, run: () => openSettingsTab('design') },
        { group: actions, title: T('KI-Assistent einrichten'), icon: 'sparkles', keywords: 'ki ai ollama modell', searchOnly: true, run: () => showAiSettingsModal() },
        { group: actions, title: T('Darstellung: Hell'), icon: 'eye', keywords: 'light theme hell', searchOnly: true, run: () => RechlyAppearance.set('light') },
        { group: actions, title: T('Darstellung: Dunkel'), icon: 'moon', keywords: 'dark theme dunkel nacht', searchOnly: true, run: () => RechlyAppearance.set('dark') },
        { group: actions, title: T('Darstellung: wie das System'), icon: 'monitor', keywords: 'system theme automatisch', searchOnly: true, run: () => RechlyAppearance.set('system') },
        { group: actions, title: T('Seitenleiste ein- oder ausklappen'), icon: 'sidebar', hint: shortcutLabel('B'), keywords: 'sidebar menü', searchOnly: true, run: () => RechlySidebar.toggleRail() },
        { group: actions, title: T('Überfällige Rechnungen anzeigen'), icon: 'alert', keywords: 'mahnung offen fällig', searchOnly: true, run: () => openInvoiceFilter('overdue') },
        ...PALETTE_PAGES.map(([view, label, iconName]) => ({ group: pages, title: T(label), icon: iconName, keywords: view, run: () => (view === 'settings' ? openSettingsTab('company') : showView(view)) })),
      ];
      const recentInvoices = [...(currentStore.invoices || [])].sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
      recentInvoices.forEach((inv, index) => entries.push({
        group: T('Rechnungen'), icon: 'receipt', searchOnly: index >= 5,
        title: `${inv.invoice_number || T('Ohne Nummer')} · ${clientName(inv.client_id)}`,
        subtitle: `${money(signedGross(inv))} · ${dateLabel(inv.issue_date)} · ${isOverdue(inv) ? T('Überfällig') : (INVOICE_STATUSES.find(st => st.value === normalizeInvoiceStatus(inv.status))?.label || '')}`,
        keywords: [inv.total_gross, ...(inv.items || []).map(it => it.description)].join(' '),
        run: () => { showView('invoices'); editInvoice(inv.id); },
      }));
      (currentStore.offers || []).forEach(offer => entries.push({
        group: T('Angebote'), icon: 'file', searchOnly: true,
        title: `${offer.offer_number || T('Angebot')} · ${clientName(offer.client_id)}`,
        subtitle: `${money(offer.total_gross)} · ${dateLabel(offer.issue_date)}`,
        keywords: [offer.total_gross, ...(offer.items || []).map(it => it.description)].join(' '),
        run: () => { showView('offers'); previewOffer(offer.id); },
      }));
      clients.forEach(client => entries.push({
        group: T('Kunden'), icon: 'users', searchOnly: true,
        title: client.name || T('Unbekannter Kunde'),
        subtitle: [client.contact_person, client.city, client.email].filter(Boolean).join(' · '),
        keywords: [client.customer_number, client.vat_id, client.leitweg_id, client.postal_code].filter(Boolean).join(' '),
        run: () => { showView('clients'); editClient(client.id); },
      }));
      (currentStore.products || []).forEach(product => entries.push({
        group: T('Leistungen & Artikel'), icon: 'package', searchOnly: true,
        title: product.name || T('Leistung'),
        subtitle: `${money(product.price)} · ${product.unit_of_measure || ''}`,
        keywords: product.description || '',
        run: () => { showView('products'); editProduct(product.id); },
      }));
      (currentStore.expenses || []).forEach(expense => entries.push({
        group: T('Ausgaben & Belege'), icon: 'card', searchOnly: true,
        title: expense.vendor_name || T('Ausgabe'),
        subtitle: `${money(expense.amount_gross)} · ${dateLabel(expense.date)}${expense.category ? ` · ${T(expense.category)}` : ''}`,
        keywords: [expense.description, expense.amount_gross].filter(Boolean).join(' '),
        run: () => { showView('expenses'); editExpense(expense.id); },
      }));
      const business = currentStore.business || {};
      (business.projects || []).forEach(project => entries.push({ group: T('Projekte'), icon: 'folder', searchOnly: true, title: project.name, subtitle: clientName(project.client_id), keywords: project.description || '', run: () => showView('projects') }));
      (business.tasks || []).forEach(task => entries.push({ group: T('Aufgaben'), icon: 'tasks', searchOnly: true, title: task.title, subtitle: task.due_date ? dateLabel(task.due_date) : '', keywords: task.assignee || '', run: () => showView('tasks') }));
      (business.documents || []).forEach(d => entries.push({ group: T('Dokumente'), icon: 'file', searchOnly: true, title: d.title, subtitle: d.recipient || '', keywords: '', run: () => showView('documents') }));
      return entries;
    }

    /** A right-click on a table row offers the row's own buttons and menu entries as a native menu. */
    async function handleRowContextMenu(event) {
      const row = event.target?.closest?.('#content-container tbody tr');
      if (!row || !window.rechly?.popupMenu || event.target.closest('input, textarea, select') || String(window.getSelection?.() || '').trim()) return;
      const controls = Array.from(row.querySelectorAll('.row-actions > button:not(.row-menu-btn), .row-menu-item'))
        .filter(el => !el.disabled && (el.textContent.trim() || el.getAttribute('aria-label')));
      if (!controls.length) return;
      event.preventDefault();
      const firstMenuItem = controls.findIndex(el => el.classList.contains('row-menu-item'));
      const items = controls.map((el, index) => ({ label: el.textContent.trim() || el.getAttribute('aria-label'), separatorBefore: index > 0 && index === firstMenuItem }));
      row.classList.add('is-context');
      try {
        const chosen = await window.rechly.popupMenu(items);
        if (Number.isInteger(chosen) && controls[chosen]?.isConnected) controls[chosen].click();
      } finally { row.classList.remove('is-context'); }
    }

    /** Commands from the application menu (File, Go to). */
    let lastShortcutAt = 0;
    function handleMenuCommand(command) {
      if (onb || document.querySelector('dialog[open]')) return;
      if (typeof command !== 'string') return;
      // The same keys are handled in the page (keydown below). Should a system deliver the menu
      // shortcut as well, the second one is dropped instead of acting twice.
      if (Date.now() - lastShortcutAt < 350) return;
      if (command !== 'search') RechlyPalette.close(false);
      if (command === 'new-invoice') createNewInvoice();
      else if (command === 'new-offer') createNewOffer();
      else if (command === 'new-client') { showView('clients'); showNewClientModal(); }
      else if (command === 'new-expense') { showView('expenses'); showNewExpenseModal(); }
      else if (command === 'search') RechlyPalette.open();
      else if (command === 'toggle-sidebar') RechlySidebar.toggleRail();
      else if (command === 'settings') openSettingsTab('company');
      else if (command.startsWith('go:') && PALETTE_PAGES.some(([view]) => view === command.slice(3))) showView(command.slice(3));
    }

    // ─── First-Run Setup Assistant ───
    const ONB_STEPS = [
      { id: 'welcome', label: T('Willkommen') },
      { id: 'privacy', label: T('Datenschutz & Berechtigungen') },
      { id: 'components', label: T('KI-Modell & Hardware') },
      { id: 'company', label: T('Firmendaten') },
      { id: 'done', label: T('Fertig') },
    ];
    const SAMPLE_COMPANY_VAT_ID = 'DE123456789';
    const LEGAL_FORMS = ['Einzelunternehmen', 'Freiberufler', 'GbR', 'UG (haftungsbeschränkt)', 'GmbH', 'OHG', 'KG', 'e.K.', 'AG'];

    let onb = null;

    function esc(value) {
      return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    }

    function formatBytes(n) {
      if (!n) return '0 MB';
      return n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(0)} MB`;
    }

    function isValidIban(value) {
      const iban = value.replace(/\s+/g, '').toUpperCase();
      if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
      const rearranged = iban.slice(4) + iban.slice(0, 4);
      let remainder = 0;
      for (const ch of rearranged) {
        const digits = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
        for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
      }
      return remainder === 1;
    }

    function companyForOnboarding(comp) {
      // The default vault ships with a sample company; don't pre-fill the form with its fake data.
      const isSample = comp.vat_id === SAMPLE_COMPANY_VAT_ID;
      if (!isSample) return { country: 'DE', ...comp };
      return {
        name: '', legal_form: '', address_line1: '', postal_code: '', city: '', country: 'DE',
        email: '', phone: '', vat_id: '', tax_number: '', bank_name: '', bank_iban: '', bank_bic: '',
        is_small_business: false,
        payment_terms_default: comp.payment_terms_default || 'Zahlbar innerhalb von 14 Tagen ohne Abzug.',
        invoice_template: comp.invoice_template || 'classic',
        ...(comp.logo_base64 ? { logo_base64: comp.logo_base64 } : {}),
      };
    }

    async function showOnboarding() {
      const ai = currentStore.aiSettings || {};
      const prev = currentStore.onboarding;
      const [info, profile] = await Promise.all([
        window.rechly.getAppInfo(),
        window.rechly.getSystemProfile(),
      ]);
      const cloudProvider = ai.active_provider === 'openai' || ai.active_provider === 'anthropic';
      const initialTier = ai.selected_tier || profile?.recommendedTier || DEFAULT_TIER;
      onb = {
        step: 0,
        info,
        systemProfile: profile,
        selectedTier: initialTier,
        storageConsent: Boolean(prev),
        cloudOptIn: prev ? Boolean(prev.cloud_ai_opt_in) : false,
        aiChoice: prev && cloudProvider && prev.cloud_ai_opt_in ? ai.active_provider : 'ollama',
        cloudKey: { openai: ai.openai_key || '', anthropic: ai.anthropic_key || '' },
        cloudTest: '',
        ollama: null,
        launching: false,
        pull: null,
        pullTier: null,
        removeSamples: !prev,
        company: companyForOnboarding(currentStore.company || {}),
      };
      document.getElementById('onboarding').style.display = 'flex';
      renderOnboarding();
    }

    function onbStepId() { return ONB_STEPS[onb.step].id; }

    function renderOnboarding() {
      document.getElementById('onb-steps').innerHTML = ONB_STEPS.map((s, i) =>
        `<div class="onb-step ${i < onb.step ? 'done' : i === onb.step ? 'active' : ''}">${i + 1}. ${s.label}</div>`
      ).join('');
      document.getElementById('onb-error').innerText = '';
      document.getElementById('onb-back').style.visibility = onb.step === 0 ? 'hidden' : 'visible';
      const next = document.getElementById('onb-next');
      next.innerText = onbStepId() === 'welcome' ? T('Einrichtung starten') : onbStepId() === 'done' ? T('Rechly starten') : T('Weiter');
      next.disabled = false;

      const body = document.getElementById('onb-body');
      const renderers = {
        welcome: renderOnbWelcome,
        privacy: renderOnbPrivacy,
        components: renderOnbComponents,
        company: renderOnbCompany,
        done: renderOnbDone,
      };
      body.innerHTML = renderers[onbStepId()]();
      document.querySelector('#onboarding').scrollTop = 0;
    }

    function onbError(message) {
      document.getElementById('onb-error').innerText = message;
    }

    function renderOnbWelcome() {
      const features = [
        [icon('file'), T('Rechnungen & Angebote'), T('Rechnungen mit fortlaufenden Nummern erstellen, Angebote mit einem Klick umwandeln, Status verfolgen.')],
        [icon('landmark'), T('E-Rechnung & DATEV'), T('XRechnung 3.0, ZUGFeRD 2.3 (PDF/A-3) und DATEV-Buchungsstapel für Ihre Steuerberatung.')],
        [icon('sparkles'), T('KI-Schnellerfassung'), T('Rechnung als Satz eintippen, die KI füllt den Entwurf aus. Lokal mit Rechly V6 oder per Cloud.')],
        [icon('lock'), T('Lokal gespeichert'), T('Keine Anmeldung, kein Cloud-Server: Ihre Daten liegen in einer Datei auf diesem Gerät. Internet brauchen nur die optionale Cloud-KI und die Update-Prüfung.')],
      ];
      return `
        <div class="onb-title" style="display:flex; align-items:center; gap:12px;">
          <img class="onb-brand-logo" src="logo.png" alt="Rechly" width="44" height="44" style="border-radius:10px; object-fit:contain; background:#fff; border:1px solid #e2e8f0; flex-shrink:0;">
          <span>${T('Willkommen bei Rechly')}</span>
        </div>
        <div class="onb-language" role="group" aria-label="Sprache / Language" style="display:flex; align-items:center; gap:8px; margin:-4px 0 12px;">
          <span style="font-size:12px; font-weight:600; color:#475569;">${icon('globe')}Sprache / Language:</span>
          <button type="button" class="btn btn-sm ${RechlyI18n.uiLanguage === 'en' ? 'btn-secondary' : 'btn-primary'}" aria-pressed="${RechlyI18n.uiLanguage !== 'en'}" onclick="onbSetLanguage('de')">Deutsch</button>
          <button type="button" class="btn btn-sm ${RechlyI18n.uiLanguage === 'en' ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${RechlyI18n.uiLanguage === 'en'}" onclick="onbSetLanguage('en')">English</button>
        </div>
        <div class="onb-lead">
          ${T('Rechly ist Ihre Rechnungssoftware für Freelancer und kleine Unternehmen, die vollständig auf Ihrem Rechner läuft. In wenigen Schritten richten wir Datenschutz, die lokale KI und Ihre Firmendaten ein. Das dauert etwa 3 Minuten.')}
        </div>
        <div class="onb-features">
          ${features.map(([ico, title, text]) => `<div class="onb-feature"><div class="ico">${ico}</div><div><b>${title}</b><span>${text}</span></div></div>`).join('')}
        </div>
        <div class="onb-section" style="margin-top:20px; display:flex; align-items:center; justify-content:space-between; gap:16px;">
          <p>${T('Sie nutzen Rechly bereits auf einem anderen Gerät? Stellen Sie Ihr Backup wieder her, dann sind Ihre Firmendaten schon ausgefüllt.')}</p>
          <button class="btn btn-secondary btn-sm" style="flex-shrink:0;" onclick="onbRestoreBackup()">${icon('upload') + T('Backup wiederherstellen…')}</button>
        </div>
      `;
    }

    /** First run: pick the interface language. Documents stay German until changed in the settings. */
    async function onbSetLanguage(lang) {
      const next = lang === 'en' ? 'en' : 'de';
      if (next === RechlyI18n.uiLanguage) return;
      try {
        await window.rechly.setLanguages({ ui: next });
      } catch (err) {
        onbError(err?.message || T('Sprache konnte nicht gespeichert werden.'));
        return;
      }
      window.location.reload();
    }

    async function onbRestoreBackup() {
      const res = await StorageUI.importBackup();
      if (!res) return;
      currentStore = await window.rechly.getStore();
      onb.company = companyForOnboarding(currentStore.company || {});
      onb.removeSamples = false;
      showToast(T('Backup wiederhergestellt'));
      onb.step = 1;
      renderOnboarding();
    }

    function renderOnbPrivacy() {
      return `
        <div class="onb-title">${T('Datenschutz & Berechtigungen')}</div>
        <div class="onb-lead">${T('Rechly braucht keine Systemberechtigungen wie Kamera, Mikrofon, Kontakte oder Standort. Bitte bestätigen Sie, wie Ihre Daten behandelt werden.')}</div>

        <div class="onb-section">
          <h4>${icon('save') + T('Lokale Speicherung')} <span style="color:var(--danger)">*</span></h4>
          <p>${T('Rechnungen, Kunden und Einstellungen werden in dieser lokalen SQLite-Datenbank gespeichert. Die Geschäftsdatenbank ist nicht verschlüsselt; nutzen Sie FileVault oder BitLocker zum Schutz Ihres Geräts:')}</p>
          <span class="onb-path">${esc(onb.info?.vaultPath || 'rechly.sqlite')}</span>
          <label class="onb-check">
            <input type="checkbox" id="onb-consent" ${onb.storageConsent ? 'checked' : ''} onchange="onb.storageConsent = this.checked">
            <span>${T('Ich habe verstanden, dass meine Daten nur auf diesem Gerät liegen und ich selbst für regelmäßige Backups verantwortlich bin (beachten Sie die für Ihre Unterlagen geltenden Aufbewahrungsfristen).')}</span>
          </label>
        </div>

        <div class="onb-section">
          <h4>${icon('globe') + T('Internetzugriff')}</h4>
          <p>${T('Rechly funktioniert ohne Internet. Eine Verbindung wird nur für Folgendes genutzt: die lokale KI über')} <code>localhost</code>${T(', den einmaligen Download des KI-Modells und – falls Sie es unten erlauben – Cloud-KI-Anbieter.')}</p>
          <label class="onb-check">
            <input type="checkbox" id="onb-cloud" ${onb.cloudOptIn ? 'checked' : ''} onchange="onb.cloudOptIn = this.checked; if (!this.checked && onb.aiChoice !== 'ollama') onb.aiChoice = 'ollama';">
            <span><b>${T('Cloud-KI erlauben (optional).')}</b> ${T('Bei der KI-Schnellerfassung werden Ihr eingegebener Text und Ihre Kundennamen an OpenAI bzw. Anthropic übertragen. Ohne diese Erlaubnis nutzt Rechly nur lokale KI.')}</span>
          </label>
        </div>

        <div class="onb-section">
          <h4>${icon('folder') + T('Dateizugriff')}</h4>
          <p>${T('PDFs, XRechnungen, DATEV-Exporte und Backups werden nur dort gespeichert, wo Sie es im Speichern-Dialog auswählen. Rechly liest oder schreibt keine anderen Dateien.')}</p>
        </div>
      `;
    }

    async function onbRefreshOllama() {
      const host = currentStore.aiSettings?.ollama_host || 'http://localhost:11434';
      const [install, status, profile] = await Promise.all([
        window.rechly.detectOllama(),
        window.rechly.checkOllama(host),
        onb?.systemProfile ? Promise.resolve(onb.systemProfile) : window.rechly.getSystemProfile(),
      ]);
      if (onb) {
        onb.systemProfile = profile;
        if (!onb.selectedTier) {
          onb.selectedTier = currentStore.aiSettings?.selected_tier || profile?.recommendedTier || DEFAULT_TIER;
        }
        // An older model that is not installed is no longer offered here.
        if (RECHLY_MODEL_FAMILY[onb.selectedTier]?.legacy && status.connected && !status.installedTiers?.[onb.selectedTier]) {
          onb.selectedTier = DEFAULT_TIER;
        }
        onb.ollama = {
          // A reachable server counts as installed even if we didn't find the app (e.g. custom install path).
          installed: install.installed || status.connected,
          connected: Boolean(status.connected),
          installedTiers: status.installedTiers || {},
          activeTier: status.activeTier || onb.selectedTier,
          hasModel: Boolean(status.hasFeaturedModel),
          error: status.error,
        };
      }
      if (onbStepId() === 'components') renderOnboarding();
    }

    async function onbLaunchOllama() {
      onb.launching = true;
      renderOnboarding();
      const res = await window.rechly.launchOllama();
      if (!res.success) {
        onb.launching = false;
        renderOnboarding();
        return onbError(T('Ollama konnte nicht gestartet werden: {0}', [res.error]));
      }
      const host = currentStore.aiSettings?.ollama_host || 'http://localhost:11434';
      for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 1000));
        const status = await window.rechly.checkOllama(host);
        if (status.connected) break;
      }
      onb.launching = false;
      await onbRefreshOllama();
    }

    async function onbActivateTier(tierId) {
      if (!onb) return;
      onb.selectedTier = tierId;
      await window.rechly.setActiveTier(tierId);
      currentStore = await window.rechly.getStore();
      updateAiStatusPill();
      showToast(T('{0} aktiviert!', [RECHLY_MODEL_FAMILY[tierId].name]));
      await onbRefreshOllama();
    }

    async function onbPullTierModel(tierId) {
      const tier = RECHLY_MODEL_FAMILY[tierId];
      if (!tier || !onb) return;
      onb.selectedTier = tierId;
      onb.pullTier = tierId;
      onb.pull = { status: T('Starte Download…'), completed: 0, total: 0, percent: 0 };
      renderOnboarding();

      const unsubscribe = window.rechly.onPullProgress(p => {
        onb.pull = { ...onb.pull, ...p };
        const pct = p.percent ?? (p.total ? Math.round((p.completed || 0) / p.total * 100) : 0);
        const bar = document.getElementById(`onb-pull-bar-${tierId}`);
        const label = document.getElementById(`onb-pull-label-${tierId}`);
        const pctLabel = document.getElementById(`onb-pull-pct-${tierId}`);
        if (bar) bar.style.width = `${pct}%`;
        if (pctLabel) pctLabel.innerText = `${pct}%`;
        if (label) {
          label.innerText = p.total
            ? `${formatBytes(p.completed)} / ${formatBytes(p.total)} • ${pct}%`
            : p.status;
        }
      });

      const res = await window.rechly.pullModel(currentStore.aiSettings?.ollama_host || 'http://localhost:11434', tier.modelIdentifier);
      unsubscribe();
      onb.pull = null;
      onb.pullTier = null;

      if (res.success) {
        await window.rechly.setActiveTier(tierId);
        currentStore = await window.rechly.getStore();
        showToast(T('{0} installiert & aktiviert!', [tier.name]));
        updateAiStatusPill();
      } else {
        onbError(T('Download fehlgeschlagen: {0}', [res.error]));
      }
      await onbRefreshOllama();
    }

    function onbSelectAi(choice) {
      if ((choice === 'openai' || choice === 'anthropic') && !onb.cloudOptIn) {
        return onbError(T('Cloud-KI ist nicht erlaubt. Aktivieren Sie sie im Schritt „Datenschutz & Berechtigungen“.'));
      }
      onb.aiChoice = choice;
      onb.cloudTest = '';
      renderOnboarding();
    }

    async function onbTestCloud() {
      const key = onb.cloudKey[onb.aiChoice];
      onb.cloudTest = T('Prüfe Verbindung…');
      renderOnboarding();
      const res = onb.aiChoice === 'openai' ? await window.rechly.testOpenAi(key) : await window.rechly.testAnthropic(key);
      onb.cloudTest = res.success ? T('Verbindung erfolgreich') : T('Fehler: {0}', [res.error]);
      renderOnboarding();
    }

    function renderOnbComponents() {
      if (!onb.ollama) {
        onbRefreshOllama();
      }
      const o = onb.ollama;
      const profile = onb.systemProfile;
      const cloudDisabled = !onb.cloudOptIn;
      const choices = [
        ['ollama', icon('monitor') + T('Lokale KI (Ollama)'), T('Empfohlen. Läuft direkt auf Ihrem Rechner, Rechnungstexte werden nicht an einen KI-Anbieter gesendet.')],
        ['openai', icon('zap') + T('OpenAI'), T('Cloud. Benötigt einen API-Key.')],
        ['anthropic', icon('cpu') + T('Anthropic Claude'), T('Cloud. Benötigt einen API-Key.')],
      ];

      let detail = '';
      if (onb.aiChoice === 'ollama') {
        let runtimeRow = '';
        if (!o) {
          runtimeRow = `<p class="onb-hint" style="margin-bottom:12px;">${icon('clock') + T('Prüfe installierte Komponenten…')}</p>`;
        } else if (!o.installed) {
          runtimeRow = `
            <div style="background:#fffbeb; border:1px solid #fef3c7; border-radius:var(--radius); padding:12px 16px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
              <div>
                <b>${T('Ollama installieren')}</b>
                <div style="font-size:12px; color:#92400e; margin-top:2px;">${T('Ollama ist erforderlich, um lokale KI-Modelle auszuführen.')}</div>
              </div>
              <a class="btn btn-primary btn-sm" href="https://ollama.com/download" target="_blank">${T('Herunterladen ↗')}</a>
            </div>
          `;
        } else if (!o.connected) {
          runtimeRow = `
            <div style="background:#fffbeb; border:1px solid #fef3c7; border-radius:var(--radius); padding:12px 16px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
              <div>
                <b>${T('Ollama starten')}</b>
                <div style="font-size:12px; color:#92400e; margin-top:2px;">${T('Der lokale KI-Dienst ist installiert, aber aktuell offline.')}</div>
              </div>
              <button class="btn btn-primary btn-sm" ${onb.launching ? 'disabled' : ''} onclick="onbLaunchOllama()">${onb.launching ? icon('clock') + T('Starte…') : T('Dienst starten')}</button>
            </div>
          `;
        }

        const recommendedTierObj = RECHLY_MODEL_FAMILY[profile?.recommendedTier || DEFAULT_TIER];
        const hwBanner = `
          <div class="hw-banner">
            <div>
              ${icon('monitor') + T('Erkanntes System:')} <b>${esc(profile?.cpuModel || T('Prozessor'))}</b> • <b>${profile?.totalRamGb ?? '?'} ${T('GB RAM')}</b> ${T('• Empfohlen:')} <span class="hw-badge-rec">${icon('star')}${esc(recommendedTierObj.name)}</span>
              <div style="font-size:11.5px; margin-top:3px; color:#15803d;">${esc(profile?.recommendationReason || '')}</div>
            </div>
          </div>
        `;

        const selectedTier = onb.selectedTier || profile?.recommendedTier || DEFAULT_TIER;
        const tierCards = `
          <div class="tier-grid">
            ${offeredTiers(o?.installedTiers, selectedTier).map(tier => {
              const isSelected = tier.id === selectedTier;
              const isRecommended = profile?.recommendedTier === tier.id;
              const isInstalled = Boolean(o?.connected && o.installedTiers?.[tier.id]);
              const isPulling = Boolean(onb.pull && onb.pullTier === tier.id);
              const isActive = (currentStore.aiSettings?.selected_tier === tier.id || currentStore.aiSettings?.ollama_model === tier.modelIdentifier);

              let actionHtml = '';
              if (isPulling) {
                const pct = onb.pull.percent ?? (onb.pull.total ? Math.round((onb.pull.completed || 0) / onb.pull.total * 100) : 0);
                actionHtml = `
                  <div class="tier-pull-progress">
                    <div class="tier-pull-label">
                      <span id="onb-pull-label-${tier.id}" style="font-size:10.5px;">${onb.pull.total ? `${formatBytes(onb.pull.completed)} / ${formatBytes(onb.pull.total)} • ${pct}%` : onb.pull.status}</span>
                      <span id="onb-pull-pct-${tier.id}">${pct}%</span>
                    </div>
                    <div class="tier-pull-bar-wrap"><div id="onb-pull-bar-${tier.id}" class="tier-pull-bar" style="width:${pct}%"></div></div>
                  </div>
                `;
              } else if (isInstalled) {
                actionHtml = `
                  <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                    <span style="color:#15803d; font-weight:700; font-size:12px;">${icon('check') + T('Installiert')}</span>
                    ${isActive
                      ? ('<span class="badge" style="background:#dcfce7; color:#15803d; font-weight:700;">' + T('Aktiv') + '</span>')
                      : `<button class="btn btn-primary btn-sm" onclick="event.stopPropagation(); onbActivateTier('${tier.id}')">${T('Aktivieren')}</button>`}
                  </div>
                `;
              } else {
                actionHtml = `
                  <button class="btn btn-primary btn-sm" style="width:100%;" ${!o?.connected ? `disabled title="${T('Ollama starten')}"` : ''} onclick="event.stopPropagation(); onbPullTierModel('${tier.id}')">
                    ${icon('download') + T('Herunterladen ({0})', [tier.downloadSize])}
                  </button>
                `;
              }

              return `
                <div class="tier-card ${isSelected ? 'selected' : ''} ${isInstalled && isActive ? 'active-model' : ''}" onclick="onb.selectedTier = '${tier.id}'; renderOnboarding();">
                  <div class="tier-card-header">
                    <div>
                      <div class="tier-card-title">
                        <input type="radio" name="onb-tier-sel" ${isSelected ? 'checked' : ''} style="cursor:pointer;" onchange="onb.selectedTier = '${tier.id}'; renderOnboarding();">
                        <span>${esc(tier.name)}</span>
                      </div>
                      ${isRecommended ? ('<span class="hw-badge-rec" style="margin-top:4px;">' + icon('star') + T('Empfohlen für Ihr Gerät') + '</span>') : ''}
                    </div>
                    <span class="tier-badge-tag tag-${tier.id.replace('.', '')}">${tier.tag}</span>
                  </div>
                  <div class="tier-badge-highlight">${esc(tier.badge)}</div>
                  <div class="tier-meta">
                    <div class="tier-meta-item">${icon('ruler')}<b>${esc(tier.paramSize)}</b></div>
                    <div class="tier-meta-item">${icon('download') + T('Download:')} <b>${esc(tier.downloadSize)}</b></div>
                    <div class="tier-meta-item">${icon('cpu')}RAM: <b>${esc(tier.ramRequired)}</b></div>
                  </div>
                  <div class="tier-desc">${esc(tier.description)}</div>
                  ${tier.legacy ? '' : `<div class="tier-rec-hw"><b>${T('Geeignet für:')}</b> ${esc(tier.recommendedFor)}</div>`}
                  <div class="tier-actions">
                    ${actionHtml}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;

        detail = `
          ${runtimeRow}
          ${hwBanner}
          ${tierCards}
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
            <span class="onb-hint">${T('Tipp: Sie können das Modell auch später jederzeit unter „Einstellungen & KI“ mit einem Klick wechseln oder nachladen.')}</span>
            <button class="btn btn-secondary btn-sm" style="flex-shrink:0;" onclick="onb.ollama = null; onbRefreshOllama();">${icon('refresh') + T('Erneut prüfen')}</button>
          </div>
        `;
      } else {
        const label = onb.aiChoice === 'openai' ? T('OpenAI API-Key (sk-…)') : T('Anthropic API-Key (sk-ant-…)');
        detail = `
          <div class="form-group">
            <label>${label}</label>
            <div style="display:flex; gap:8px;">
              <input type="password" id="onb-cloud-key" style="flex:1;" value="${esc(onb.cloudKey[onb.aiChoice])}" oninput="onb.cloudKey[onb.aiChoice] = this.value.trim()">
              <button class="btn btn-secondary btn-sm" onclick="onbTestCloud()">${T('Verbindung testen')}</button>
            </div>
            <div class="onb-hint">${esc(onb.cloudTest) || T('Der Schlüssel wird durch den sicheren Betriebssystemspeicher geschützt.')}</div>
          </div>`;
      }

      return `
        <div class="onb-title">${T('KI-Modell & Hardware')}</div>
        <div class="onb-lead">${T('Wählen Sie das passende KI-Modell für Ihr System. Die Rechly-Modelle laufen direkt auf Ihrem Computer.')}</div>
        <div class="onb-choices">
          ${choices.map(([id, title, text]) => {
            const disabled = id !== 'ollama' && cloudDisabled;
            return `<div class="onb-choice ${onb.aiChoice === id ? 'active' : ''} ${disabled ? 'disabled' : ''}" onclick="onbSelectAi('${id}')"><b>${title}</b>${disabled ? T('Erfordert Cloud-Erlaubnis (Schritt 2).') : text}</div>`;
          }).join('')}
        </div>
        ${detail}
      `;
    }

    function renderOnbCompany() {
      const c = onb.company;
      const field = (id, key, label, opts = {}) => `
        <div class="form-group" ${opts.span ? 'style="grid-column: span 2;"' : ''}>
          <label>${label}${opts.required ? ' <span class="req">*</span>' : ''}</label>
          <input type="${opts.type || 'text'}" id="onb-${id}" data-key="${key}" value="${esc(c[key])}" placeholder="${esc(opts.placeholder || '')}" ${opts.list ? `list="${opts.list}"` : ''}>
        </div>`;
      return `
        <div class="onb-title">${T('Ihre Firmendaten')}</div>
        <div class="onb-lead">${T('Diese Angaben erscheinen auf jeder Rechnung. Pflichtfelder nach § 14 UStG sind mit')} <span style="color:var(--danger)">*</span> ${T('markiert. Sie können alles später in den Einstellungen ändern.')}</div>
        <datalist id="onb-legal-forms">${LEGAL_FORMS.map(f => `<option value="${f}">`).join('')}</datalist>
        <div class="form-grid">
          ${field('name', 'name', T('Firmenname / Ihr Name'), { required: true, placeholder: T('z. B. Müller Design') })}
          ${field('legal', 'legal_form', T('Rechtsform'), { list: 'onb-legal-forms', placeholder: T('z. B. Einzelunternehmen') })}
          ${field('addr', 'address_line1', T('Straße & Hausnummer'), { required: true })}
          ${field('plz', 'postal_code', 'PLZ', { required: true })}
          ${field('city', 'city', T('Stadt'), { required: true })}
          ${field('country', 'country', T('Land (ISO-Code)'), { placeholder: 'DE' })}
          ${field('email', 'email', T('E-Mail'), { type: 'email' })}
          ${field('phone', 'phone', T('Telefon'), { type: 'tel' })}
          ${field('tax', 'tax_number', T('Steuernummer'), { placeholder: T('z. B. 21/123/45678 oder 35123/45678 (BW)') })}
          ${field('vat', 'vat_id', 'USt-IdNr.', { placeholder: 'z. B. DE123456789' })}
        </div>
        <div class="onb-hint" style="margin:-4px 0 14px;">${T('Steuernummer')} <b>${T('oder')}</b> ${T('USt-IdNr. ist Pflicht.')}</div>
        <div class="form-grid">
          ${field('iban', 'bank_iban', 'IBAN', { placeholder: 'DE00 0000 0000 0000 0000 00' })}
          ${field('bic', 'bank_bic', 'BIC')}
          ${field('bank', 'bank_name', T('Bankname'), { span: true })}
        </div>
        <label class="onb-check" style="margin-top:4px;">
          <input type="checkbox" id="onb-smallbiz" ${c.is_small_business ? 'checked' : ''}>
          <span><b>${T('Kleinunternehmerregelung (§ 19 UStG)')}</b> ${T('– Rechnungen ohne Umsatzsteuer ausstellen.')}</span>
        </label>
        <div class="form-group" style="margin-top:14px;">
          <label>${T('Firmenlogo (optional)')}</label>
          <div style="display:flex; align-items:center; gap:16px; margin-top:4px;">
            <div id="onb-logo-preview" style="width:140px; height:50px; border:1px dashed #cbd5e1; border-radius:6px; display:flex; align-items:center; justify-content:center; background:#f8fafc; padding:4px; overflow:hidden;">
              ${c.logo_base64 ? `<img src="${c.logo_base64}" alt="${T('Logo')}" style="max-width:100%; max-height:100%; object-fit:contain;">` : `<span style="font-size:11px; color:#94a3b8;">${T('Kein Logo')}</span>`}
            </div>
            <div>
              <input type="file" id="onb-logo-input" accept="image/png,image/jpeg,image/webp,image/svg+xml" style="display:none;" onchange="onbHandleLogoSelect(event)">
              <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('onb-logo-input').click()">${icon('folder') + T('Logo auswählen')}</button>
              ${c.logo_base64 ? `<button type="button" class="btn btn-secondary btn-sm" style="color:#ef4444; margin-left:6px;" onclick="onbRemoveLogo()" aria-label="${T('Logo entfernen')}">${icon('x')}</button>` : ''}
            </div>
          </div>
        </div>
        <div class="form-group" style="margin-top:14px;">
          <label>${T('Standard-Zahlungsbedingungen')}</label>
          <textarea id="onb-terms" rows="2">${esc(c.payment_terms_default)}</textarea>
        </div>
      `;
    }

    async function onbHandleLogoSelect(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        const normalized = await normalizeLogoFile(file);
        onb.company.logo_base64 = normalized;
        renderOnboarding();
      } catch (err) {
        document.getElementById('onb-error').innerText = err.message;
      }
    }

    function onbRemoveLogo() {
      delete onb.company.logo_base64;
      renderOnboarding();
    }

    function onbCollectCompany() {
      document.querySelectorAll('#onb-body input[data-key]').forEach(el => { onb.company[el.dataset.key] = el.value.trim(); });
      onb.company.country = (onb.company.country || 'DE').toUpperCase();
      onb.company.is_small_business = document.getElementById('onb-smallbiz').checked;
      onb.company.payment_terms_default = document.getElementById('onb-terms').value.trim();
    }

    function onbValidateCompany() {
      const c = onb.company;
      const missing = [['name', T('Firmenname')], ['address_line1', T('Straße')], ['postal_code', 'PLZ'], ['city', T('Stadt')]]
        .filter(([k]) => !c[k]).map(([, label]) => label);
      if (missing.length) return T('Bitte ausfüllen: {0}', [missing.join(', ')]);
      if (!c.tax_number && !c.vat_id) return T('Bitte Steuernummer oder USt-IdNr. angeben.');
      if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) return T('Die E-Mail-Adresse ist ungültig.');
      if (c.bank_iban && !isValidIban(c.bank_iban)) return T('Die IBAN ist ungültig (Prüfsumme stimmt nicht).');
      if (c.country && !/^[A-Z]{2}$/.test(c.country)) return T('Land bitte als 2-stelligen ISO-Code angeben (z. B. DE).');
      return '';
    }

    function renderOnbDone() {
      const o = onb.ollama;
      const activeTierId = currentStore.aiSettings?.selected_tier || onb.selectedTier || DEFAULT_TIER;
      const activeTierObj = RECHLY_MODEL_FAMILY[activeTierId] || RECHLY_MODEL_FAMILY[DEFAULT_TIER];
      const isInstalled = Boolean(o?.installedTiers?.[activeTierId] || o?.hasModel);
      const aiText = onb.aiChoice === 'ollama'
        ? (isInstalled ? T('Lokale KI {0} ist einsatzbereit.', [activeTierObj.name]) : T('Lokale KI ({0}) noch nicht geladen – der Regel-Parser springt ein.', [activeTierObj.name]))
        : T('{0} (Cloud) ist ausgewählt.', [onb.aiChoice === 'openai' ? 'OpenAI' : T('Anthropic Claude')]);
      const hasSamples = (currentStore.invoices || []).some(i => i.id === 'inv-sample-1') || (currentStore.clients || []).some(c => c.id === 'client-sample-1');
      return `
        <div class="onb-title">${T('Alles bereit!')}</div>
        <div class="onb-lead">${T('Rechly ist eingerichtet. Hier ist eine Zusammenfassung:')}</div>
        <ul class="onb-checklist">
          <li><span class="state">${icon('check')}</span><div class="text"><b>${T('Lokaler Tresor')}</b><small>${esc(onb.info?.vaultPath || '')}</small></div></li>
          <li><span class="state">${onb.cloudOptIn ? icon('globe') : icon('lock')}</span><div class="text"><b>${T('Cloud-KI')} ${onb.cloudOptIn ? T('erlaubt') : T('nicht erlaubt')}</b><small>${onb.cloudOptIn ? T('Änderbar unter „Einstellungen & KI“.') : T('Es verlassen keine Rechnungsdaten Ihr Gerät.')}</small></div></li>
          <li><span class="state">${onb.aiChoice !== 'ollama' || isInstalled ? icon('check') : icon('alert')}</span><div class="text"><b>${T('KI-Schnellerfassung')}</b><small>${aiText}</small></div></li>
          <li><span class="state">${icon('check')}</span><div class="text"><b>${esc(onb.company.name)}</b><small>${esc(onb.company.address_line1)}, ${esc(onb.company.postal_code)} ${esc(onb.company.city)}</small></div></li>
        </ul>
        ${hasSamples ? `
        <label class="onb-check" style="margin-top:18px;">
          <input type="checkbox" ${onb.removeSamples ? 'checked' : ''} onchange="onb.removeSamples = this.checked">
          <span><b>${T('Beispieldaten entfernen')}</b> ${T('– Musterrechnung, Musterkunde und Beispielausgabe löschen. Die Vorlagen unter „Leistungen & Artikel“ bleiben erhalten.')}</span>
        </label>` : ''}
        <div class="onb-hint" style="margin-top:16px;">${T('Den Assistenten können Sie jederzeit unter „Einstellungen & KI“ erneut starten.')}</div>
      `;
    }

    async function onbSaveAiChoice() {
      const update = { active_provider: onb.aiChoice };
      if (onb.aiChoice === 'ollama' && onb.selectedTier) {
        await window.rechly.setActiveTier(onb.selectedTier);
      } else if (onb.aiChoice === 'openai') {
        update.openai_key = onb.cloudKey.openai;
      } else if (onb.aiChoice === 'anthropic') {
        update.anthropic_key = onb.cloudKey.anthropic;
      }
      currentStore.aiSettings = await window.rechly.saveAiSettings(update);
    }

    async function onbNext() {
      const step = onbStepId();
      const next = document.getElementById('onb-next');

      try {
        if (step === 'privacy') {
          if (!onb.storageConsent) return onbError(T('Bitte bestätigen Sie die lokale Speicherung, um fortzufahren.'));
          if (!onb.cloudOptIn && onb.aiChoice !== 'ollama') onb.aiChoice = 'ollama';
        }
        if (step === 'components') {
          if (onb.aiChoice !== 'ollama' && !onb.cloudKey[onb.aiChoice]) return onbError(T('Bitte API-Key eingeben oder „Lokale KI“ wählen.'));
          await onbSaveAiChoice();
        }
        if (step === 'company') {
          onbCollectCompany();
          const error = onbValidateCompany();
          if (error) return onbError(error);
          await window.rechly.saveCompany({ ...currentStore.company, ...onb.company });
        }
        if (step === 'done') {
          next.disabled = true;
          await window.rechly.completeOnboarding({ cloud_ai_opt_in: onb.cloudOptIn, remove_sample_data: onb.removeSamples });
          currentStore = await window.rechly.getStore();
          document.getElementById('onboarding').style.display = 'none';
          onb = null;
          updateSidebarCompany();
          updateBadges();
          updateAiStatusPill();
          showView('dashboard');
          showToast(T('Willkommen bei Rechly!'));
          return;
        }
      } catch (err) { onbError(err?.message || T('Speichern fehlgeschlagen. Bitte prüfen Sie Ihre Eingaben.')); return; }
      onb.step += 1;
      renderOnboarding();
    }

    function onbBack() {
      if (onbStepId() === 'company') onbCollectCompany();
      if (onb.step > 0) onb.step -= 1;
      renderOnboarding();
    }

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (onb || document.querySelector('dialog[open]')) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
      if (mod && (key === 'k' || key === 'n' || key === 'b')) lastShortcutAt = Date.now();
      if (mod && key === 'k' && !e.shiftKey) {
        e.preventDefault();
        RechlyPalette.toggle();
        return;
      }
      if (RechlyPalette.isOpen()) return;
      if (mod && key === 'n') {
        e.preventDefault();
        if (e.shiftKey) createNewOffer(); else createNewInvoice();
      }
      if (mod && key === 'f') {
        // The list that is open has its own search field; everywhere else the search window opens.
        e.preventDefault();
        const field = document.getElementById('list-search');
        if (field) { field.focus(); field.select(); } else RechlyPalette.open();
      }
      if (mod && key === 'b' && !e.shiftKey) {
        e.preventDefault();
        RechlySidebar.toggleRail();
      }
      if (mod && key === 's' && document.getElementById('save-document')) {
        e.preventDefault();
        document.getElementById('save-document').click();
      }
      if (e.key === '/' && !mod && !e.altKey && !typing) {
        e.preventDefault();
        const field = document.getElementById('list-search');
        if (field) { field.focus(); field.select(); } else RechlyPalette.open();
      }
      if (e.key === 'Escape') {
        if (e.target?.id === 'list-search' && e.target.value) { e.target.value = ''; setListSearch(currentView, ''); return; }
        document.querySelectorAll('.modal-backdrop').forEach(m => m.style.display = 'none');
        const printModal = document.getElementById('print-modal');
        if (printModal) printModal.style.display = 'none';
      }
    });

    RechlyPalette.setProvider(paletteEntries);
    document.getElementById('content-container')?.addEventListener('click', handleRowClick);
    document.addEventListener('contextmenu', handleRowContextMenu);
    window.rechly?.onMenuCommand?.(handleMenuCommand);
    {
      const keyHint = document.getElementById('palette-trigger-key');
      if (keyHint) keyHint.textContent = window.rechly?.platform === 'darwin' ? '⌘K' : `${T('Strg')} K`;
    }

    document.getElementById('print-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'print-modal') {
        closePrintModal();
      }
    });

    if (window.rechly?.platform === 'darwin') document.body.classList.add('platform-mac');
    document.querySelectorAll('.nav-item, .sidebar-header, #ai-model-indicator').forEach(el => {
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } });
    });
    window.addEventListener('unhandledrejection', (event) => showToast(event?.reason?.message ? T('Fehler: {0}', [event.reason.message]) : T('Der Vorgang konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.'), 'error'));
    init();
