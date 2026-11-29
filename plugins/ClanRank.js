(() => {
    'use strict';

    if (window.__HYDROGEN_CLAN_ROLE__) return;
    window.__HYDROGEN_CLAN_ROLE__ = false;

    const PLUGIN_ID = 'clan-role';
    const API_BASE = 'https://www.smudgy.store/api/getclanname';
    const CACHE_TTL_MS = 60_000;

    function loadEnabled() {
        try {
            const raw = localStorage.getItem('sm_plugin_' + PLUGIN_ID);
            const settings = raw ? JSON.parse(raw) : {};
            return typeof settings.enabled === 'boolean'
                ? settings.enabled
                : flase;
        } catch {
            return true;
        }
    }

    function saveEnabled() {
        try {
            localStorage.setItem(
                'sm_plugin_' + PLUGIN_ID,
                JSON.stringify({ enabled })
            );
        } catch (e) {
            console.error('[ClanRole] Could not save settings:', e);
        }
    }

    let enabled = loadEnabled();

    function el(tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    function cleanId(value) {
        if (!value) return null;
        let v = String(value).trim();
        if (v.startsWith('#')) v = v.substring(1);
        return v || null;
    }

    function getProfileContext() {
        const modal = document.querySelector('.profile-modal-cont');
        if (!modal) return null;

        const shortIdNode = modal.querySelector('.copy-cont .value');
        const shortId = shortIdNode ? cleanId(shortIdNode.textContent) : null;

        const clanNode = modal.querySelector('.clan-tag');
        if (!clanNode) {
            return { modal, shortId, clanName: null, clanNode: null };
        }

        // Read the clan name with our badge stripped out so re-injection
        // never corrupts the lookup.
        const clone = clanNode.cloneNode(true);
        clone.querySelectorAll('.clan-role-injected').forEach(n => n.remove());
        const clanName = clone.textContent.trim() || null;

        return { modal, shortId, clanName, clanNode };
    }

    const clanCache = new Map();

    async function fetchClan(clanName, { force = false } = {}) {
        if (!clanName) return null;

        const cached = clanCache.get(clanName);
        if (!force && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
            return cached.data;
        }

        try {
            const response = await fetch(
                `${API_BASE}?name=${encodeURIComponent(clanName)}`
            );
            if (!response.ok) {
                console.warn('[ClanRole] Clan fetch failed:', response.status);
                return null;
            }
            const json = await response.json();
            if (!json.success || !json.data) return null;

            clanCache.set(clanName, { data: json.data, ts: Date.now() });
            return json.data;
        } catch (err) {
            console.error('[ClanRole] Clan fetch error:', err);
            return null;
        }
    }

    // Only these three roles exist.
    const ROLE_COLOR = {
        LEADER: '#e24f4f',
        OFFICER: '#4f94f1',
        NEWBIE: '#0dc683'
    };

    const ROLE_CLASS = {
        LEADER: 'wwWnmMNW',
        OFFICER: 'wnNwM',
        NEWBIE: 'wwmWnWN'
    };

    function prettyRole(role) {
        if (!role) return '';
        return String(role).replace(/_/g, ' ');
    }

    function buildRoleBadge(role) {
        const cls = ROLE_CLASS[role];
        if (!cls) return null; // unknown role → render nothing

        // <span> so it stays inline inside .clan-tag.
        const badge = el('span', `rank ${cls} clan-role-injected`);
        badge.textContent = `[${prettyRole(role)}]`;

        badge.style.display = 'inline-block';
        badge.style.marginLeft = '0.35rem';
        badge.style.verticalAlign = 'middle';
        badge.style.lineHeight = '1';
        badge.style.color = ROLE_COLOR[role];

        return badge;
    }

    function removeInjected() {
        document
            .querySelectorAll('.clan-role-injected')
            .forEach(node => node.remove());
    }

    async function injectRole() {
        if (!enabled) return;

        const ctx = getProfileContext();
        if (!ctx) return;

        if (!ctx.clanName || !ctx.shortId || !ctx.clanNode) {
            removeInjected();
            return;
        }

        // Already injected for this clan/shortId?
        const existing = ctx.clanNode.querySelector('.clan-role-injected');
        if (
            existing &&
            existing.dataset.clan === ctx.clanName &&
            existing.dataset.shortId === ctx.shortId
        ) {
            return;
        }

        const clanData = await fetchClan(ctx.clanName);
        if (!clanData) return;

        const recheck = getProfileContext();
        if (
            !recheck ||
            recheck.shortId !== ctx.shortId ||
            recheck.clanName !== ctx.clanName ||
            !recheck.clanNode
        ) {
            return;
        }

        const member = (clanData.members || []).find(
            m => m.user && m.user.shortId === ctx.shortId
        );

        removeInjected();
        if (!member || !member.role) return;

        const badge = buildRoleBadge(member.role);
        if (!badge) return;

        badge.dataset.clan = ctx.clanName;
        badge.dataset.shortId = ctx.shortId;

        // Make sure the clan name is a single text node so the badge
        // renders inline right after it.
        const clanNode = recheck.clanNode;
        const first = clanNode.firstChild;
        if (!first || first.nodeType !== Node.TEXT_NODE) {
            clanNode.insertBefore(
                document.createTextNode(recheck.clanName),
                clanNode.firstChild
            );
        } else {
            first.textContent = recheck.clanName;
        }

        clanNode.appendChild(badge);
    }

    function makeToggleControl() {
        const root = el('div', 'sm-plugin-toggle-control');

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'sm-plugin-checkbox';
        checkbox.checked = enabled;

        const segment = el('div', 'sm-plugin-seg');
        const pill = el('span', 'sm-plugin-seg-pill');

        const offButton = el('button', 'sm-plugin-seg-btn sm-plugin-seg-off', 'Disabled');
        offButton.type = 'button';

        const onButton = el('button', 'sm-plugin-seg-btn sm-plugin-seg-on', 'Enabled');
        onButton.type = 'button';

        function sync() {
            checkbox.checked = enabled;
            offButton.classList.toggle('sm-selected', !enabled);
            onButton.classList.toggle('sm-selected', enabled);
            offButton.setAttribute('aria-pressed', String(!enabled));
            onButton.setAttribute('aria-pressed', String(enabled));
        }

        function setState(value) {
            if (enabled === value) return;

            segment.classList.remove('sm-plugin-seg-go');
            void segment.offsetWidth;
            segment.classList.add('sm-plugin-seg-go');

            enabled = value;
            saveEnabled();

            if (enabled) {
                injectRole();
            } else {
                removeInjected();
            }

            sync();
        }

        offButton.addEventListener('click', () => setState(false));
        onButton.addEventListener('click', () => setState(true));
        checkbox.addEventListener('change', () => setState(checkbox.checked));

        segment.append(pill, offButton, onButton);
        root.append(checkbox, segment);
        sync();
        return root;
    }

    function createSettings() {
        const card = el('div', 'sm-card');
        card.dataset.hydrogenPlugin = PLUGIN_ID;

        const header = el('div', 'sm-card-head');
        header.classList.add('sm-plugin-header');

        const heading = el('div', 'sm-plugin-heading');
        heading.append(
            el('div', 'sm-card-title', 'Clan Role'),
            el('div', 'sm-card-desc', 'Shows the player\u2019s clan rank next to the clan tag.')
        );

        header.append(heading, makeToggleControl());
        card.appendChild(header);
        return card;
    }

    function addSettings() {
        const pluginsTab = document.getElementById('tab-plugins');
        if (!pluginsTab) return false;
        if (pluginsTab.querySelector('[data-hydrogen-plugin="' + PLUGIN_ID + '"]')) {
            return true;
        }
        pluginsTab.appendChild(createSettings());
        return true;
    }

    let profileObserver = null;
    let settingsObserver = null;
    let debounceTimer = null;

    function scheduleInject() {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => injectRole(), 200);
    }

    function start() {
        addSettings();

        if (!document.getElementById('tab-plugins')) {
            settingsObserver = new MutationObserver(() => {
                if (addSettings()) {
                    settingsObserver.disconnect();
                    settingsObserver = null;
                }
            });
            settingsObserver.observe(document.documentElement, {
                childList: true,
                subtree: true
            });
        }

        profileObserver = new MutationObserver(mutations => {
            if (!enabled) return;

            // Ignore mutations caused by ourselves or the role-display plugin.
            const relevant = mutations.some(m => {
                const t = m.target;
                if (!(t instanceof Element)) return true;
                if (t.closest('.clan-role-injected')) return false;
                if (t.classList?.contains('clan-role-injected')) return false;
                if (t.closest('.role-klo-card')) return false;
                return true;
            });

            if (!relevant) return;

            if (document.querySelector('.profile-modal-cont')) {
                scheduleInject();
            } else {
                removeInjected();
            }
        });

        profileObserver.observe(document.body, {
            childList: true,
            subtree: true
        });

        injectRole();
    }

    if (document.body) {
        start();
    } else {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    }

    console.log('[ClanRole] Plugin loaded.');
})();   