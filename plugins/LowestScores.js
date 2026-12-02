(() => {
    'use strict';

    if (window.__HYDROGEN_LOWEST_SCORES__) return;
    window.__HYDROGEN_LOWEST_SCORES__ = true;

    const PLUGIN_ID = 'lowest-scores';
    const HOST_ID = 'lowest5-host';
    const INJECTED_CLASS = 'lowest5-injected';
    const CLAN_API = 'https://www.smudgy.store/api/getclanname?name=';
    const CLAN_SELECTOR = '.my-clan .clan-name';

    const ROLE_CLASS = {
        LEADER: 'wwWnmMNW',
        OFFICER: 'wnNwM',
        NEWBIE: 'wwmWnWN'
    };

    const ROLE_COLOR = {
        LEADER: '#ffd700',
        OFFICER: '#4da6ff',
        NEWBIE: '#9e9e9e'
    };

    function loadSettings() {
        try {
            const raw = localStorage.getItem('sm_plugin_' + PLUGIN_ID);
            const stored = raw ? JSON.parse(raw) : {};

            return {
                enabled: typeof stored.enabled === 'boolean' ? stored.enabled : false,
                counts: typeof stored.counts === 'boolean' ? stored.counts : true,
                lowest: typeof stored.lowest === 'boolean' ? stored.lowest : true
            };
        } catch (error) {
            console.warn('[LowestScores] Could not load settings:', error);
            return { enabled: false, counts: true, lowest: true };
        }
    }

    const settings = loadSettings();
    let enabled = settings.enabled;
    let settingsObserver = null;

    const state = {
        observer: null,
        intervalId: null,
        renderTimer: null,
        stopped: false
    };

    // ===== CLAN DATA =====
    let currentClanName = '';
    let currentClanData = null;
    let clanFetchToken = 0;

    function getClanName() {
        const clanEl = document.querySelector(CLAN_SELECTOR);
        return clanEl?.textContent.trim() || '';
    }

    function timeAgo(dateString) {
        const date = new Date(dateString);
        if (Number.isNaN(date.getTime())) return '';

        const seconds = Math.max(
            0,
            Math.floor((Date.now() - date.getTime()) / 1000)
        );

        if (seconds < 60) return 'just now';

        const units = [
            ['year', 31536000],
            ['month', 2592000],
            ['week', 604800],
            ['day', 86400],
            ['hour', 3600],
            ['minute', 60]
        ];

        for (const [name, size] of units) {
            const amount = Math.floor(seconds / size);

            if (amount >= 1) {
                return amount + ' ' + name + (amount === 1 ? '' : 's') + ' ago';
            }
        }

        return 'just now';
    }

    async function updateClanData() {
        const clanName = getClanName();

        if (!clanName) {
            currentClanName = '';
            currentClanData = null;
            return;
        }

        if (clanName === currentClanName && currentClanData) return;

        currentClanName = clanName;
        currentClanData = null;

        const token = ++clanFetchToken;

        try {
            const response = await fetch(
                CLAN_API + encodeURIComponent(clanName),
                { cache: 'no-store' }
            );

            if (!response.ok) throw new Error('HTTP ' + response.status);

            const result = await response.json();

            if (token !== clanFetchToken) return;

            if (result.success && result.data && Array.isArray(result.data.members)) {
                currentClanData = result.data;
            } else {
                currentClanData = null;
                console.warn('[LowestScores] Clan API returned no member data.');
            }

            scheduleRender();
        } catch (error) {
            if (token !== clanFetchToken) return;

            currentClanData = null;
            console.warn('[LowestScores] Could not fetch clan data:', error);
        }
    }

    function getMemberJoinDate(playerName) {
        if (!currentClanData?.members) return '';

        const member = currentClanData.members.find((entry) =>
            entry.user?.name?.toLowerCase() === playerName.toLowerCase()
        );

        return member?.createdAt ? timeAgo(member.createdAt) : '';
    }

    // ===== HELPERS =====
    function el(tag, className, text) {
        const element = document.createElement(tag);

        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;

        return element;
    }

    function important(element, property, value) {
        element.style.setProperty(property, value, 'important');
    }

    function getRole(roleEl) {
        if (!roleEl) return '';

        for (const node of roleEl.childNodes) {
            if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
                return node.textContent.trim();
            }
        }

        if (roleEl.classList.contains(ROLE_CLASS.LEADER)) return 'LEADER';
        if (roleEl.classList.contains(ROLE_CLASS.OFFICER)) return 'OFFICER';
        if (roleEl.classList.contains(ROLE_CLASS.NEWBIE)) return 'NEWBIE';

        return '';
    }

    function stripCount(label) {
        return label.replace(/\s*\[\d+\]\s*$/, '').trim();
    }

    // ===== ROLE COUNTING =====
    function applyRoleCounts() {
        document.querySelectorAll('.ranks-cont .ranks .rank').forEach((rankEl) => {
            const label = stripCount(rankEl.textContent);

            if (label && rankEl.textContent !== label) {
                rankEl.textContent = label;
            }
        });

        if (!settings.counts) return;

        const roleCounts = {
            LEADER: 0,
            OFFICER: 0,
            NEWBIE: 0
        };

        document.querySelectorAll('.list .item .role-select').forEach((roleEl) => {
            const role = getRole(roleEl);
            if (role in roleCounts) roleCounts[role]++;
        });

        document.querySelectorAll('.ranks-cont .ranks .rank').forEach((rankEl) => {
            const label = stripCount(rankEl.textContent);

            if (label in roleCounts) {
                rankEl.textContent = label + ' [' + roleCounts[label] + ']';
            }
        });
    }

    // ===== COLLECT PLAYERS =====
    function collectPlayers() {
        const players = [];

        document.querySelectorAll('.list .item').forEach((item) => {
            const nameEl = item.querySelector('.name');
            const statEls = item.querySelectorAll('.stats .stat');
            const roleEl = item.querySelector('.role-select');

            if (!nameEl || statEls.length < 2 || !roleEl) return;

            players.push({
                name: nameEl.textContent.trim(),
                score: parseInt(statEls[1].textContent.trim(), 10) || 0,
                role: getRole(roleEl)
            });
        });

        return players;
    }

    function getRoleColor(role, fallbackMap) {
        return fallbackMap[role] || ROLE_COLOR[role] || '#ffffff';
    }

    // ===== LOWEST-5 BLOCK =====
    function renderLowestScores() {
        if (!settings.lowest) {
            document.getElementById(HOST_ID)?.remove();
            return;
        }

        const originalRanksCont = document.querySelector('.ranks-cont');
        if (!originalRanksCont) return;

        const roleColorMap = {};

        document.querySelectorAll('.ranks-cont .ranks .rank').forEach((rankEl) => {
            const label = stripCount(rankEl.textContent);

            if (label in ROLE_CLASS) {
                roleColorMap[label] = getComputedStyle(rankEl).color;
            }
        });

        const lowest5 = collectPlayers()
            .slice()
            .sort((a, b) => a.score - b.score)
            .slice(0, 5);

        let host = document.getElementById(HOST_ID);

        if (!host) {
            host = el('div');
            host.id = HOST_ID;

            originalRanksCont.parentNode.insertBefore(
                host,
                originalRanksCont.nextSibling
            );
        }

        host.innerHTML = '';

        const block = originalRanksCont.cloneNode(true);
        block.classList.add(INJECTED_CLASS);

        const labelEl = block.querySelector('.ranks-label');
        if (labelEl) labelEl.textContent = 'lowest scores:';

        const ranksEl = block.querySelector('.ranks');

        if (ranksEl) {
            ranksEl.innerHTML = '';

            // IMPORTANT: Force the players into a vertical list.
            important(ranksEl, 'display', 'flex');
            important(ranksEl, 'flex-direction', 'column');
            important(ranksEl, 'align-items', 'stretch');
            important(ranksEl, 'justify-content', 'flex-start');
            important(ranksEl, 'flex-wrap', 'nowrap');
            important(ranksEl, 'width', '100%');
            important(ranksEl, 'gap', '8px');

            lowest5.forEach((player) => {
                const rank = el('div', 'rank ' + (ROLE_CLASS[player.role] || ''));

                rank.style.color = getRoleColor(player.role, roleColorMap);

                // Each player occupies their own full-width row.
                important(rank, 'display', 'flex');
                important(rank, 'flex-direction', 'column');
                important(rank, 'align-items', 'flex-start');
                important(rank, 'justify-content', 'flex-start');
                important(rank, 'width', '100%');
                important(rank, 'min-width', '0');
                important(rank, 'max-width', '100%');
                important(rank, 'flex', '0 0 auto');
                important(rank, 'box-sizing', 'border-box');
                important(rank, 'white-space', 'normal');
                important(rank, 'gap', '0');

                // First line: username and join date together.
                const nameLine = el('div', 'lowest5-name-line');

                important(nameLine, 'display', 'block');
                important(nameLine, 'width', '100%');
                important(nameLine, 'white-space', 'normal');
                important(nameLine, 'line-height', '1.2');

                const name = el('span', 'lowest5-name', player.name);
                important(name, 'display', 'inline');
                important(name, 'white-space', 'nowrap');

                nameLine.appendChild(name);

                const joinAge = getMemberJoinDate(player.name);

                if (joinAge) {
                    const joinDate = el(
                        'span',
                        'lowest5-join-date',
                        ' [' + joinAge + ']'
                    );

                    important(joinDate, 'display', 'inline');
                    important(joinDate, 'white-space', 'nowrap');

                    nameLine.appendChild(joinDate);
                }

                // Second line: score, aligned with the username.
                const score = el(
                    'div',
                    'lowest5-score',
                    '[' + player.score + ']'
                );

                important(score, 'display', 'block');
                important(score, 'width', '100%');
                important(score, 'margin', '0');
                important(score, 'padding', '0');
                important(score, 'text-align', 'left');
                important(score, 'line-height', '1.2');

                rank.append(nameLine, score);
                ranksEl.appendChild(rank);
            });
        }

        host.appendChild(block);
    }

    // ===== MAIN RENDER =====
    function render() {
        if (state.stopped || !enabled) return;

        try {
            applyRoleCounts();
            renderLowestScores();
        } catch (error) {
            console.warn('[LowestScores] render failed:', error);
        }
    }

    // ===== RENDER SCHEDULER =====
    function scheduleRender() {
        if (state.stopped) return;

        clearTimeout(state.renderTimer);
        state.renderTimer = setTimeout(render, 150);
    }

    // ===== OBSERVER =====
    function setupObserver() {
        state.observer = new MutationObserver((mutations) => {
            if (state.stopped || !enabled) return;

            for (const mutation of mutations) {
                const target = mutation.target;

                if (target instanceof Element && target.closest('#' + HOST_ID)) {
                    continue;
                }

                scheduleRender();
                return;
            }
        });

        state.observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true
        });

        state.intervalId = setInterval(() => {
            if (state.stopped || !enabled) return;

            const newClanName = getClanName();

            if (newClanName !== currentClanName) {
                updateClanData();
            }

            render();
        }, 2000);
    }

    // ===== STOP =====
    function stop() {
        state.stopped = true;

        clearTimeout(state.renderTimer);
        state.observer?.disconnect();
        state.observer = null;

        if (state.intervalId) clearInterval(state.intervalId);
        state.intervalId = null;

        clanFetchToken++;

        document.getElementById(HOST_ID)?.remove();

        document.querySelectorAll('.ranks-cont .ranks .rank').forEach((rankEl) => {
            const label = stripCount(rankEl.textContent);

            if (label && rankEl.textContent !== label) {
                rankEl.textContent = label;
            }
        });

        console.log('[LowestScores] stopped');
    }

    function saveSettings() {
        try {
            localStorage.setItem(
                'sm_plugin_' + PLUGIN_ID,
                JSON.stringify(settings)
            );
        } catch (error) {
            console.error('[LowestScores] Could not save settings:', error);
        }
    }

    // ===== TOGGLE CONTROL =====
    function makeToggleControl(initialValue, onChange) {
        let value = initialValue;

        const root = el('div', 'sm-plugin-toggle-control');

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'sm-plugin-checkbox';
        checkbox.checked = value;

        const segment = el('div', 'sm-plugin-seg');
        const pill = el('span', 'sm-plugin-seg-pill');

        const offButton = el(
            'button',
            'sm-plugin-seg-btn sm-plugin-seg-off',
            'Disabled'
        );

        const onButton = el(
            'button',
            'sm-plugin-seg-btn sm-plugin-seg-on',
            'Enabled'
        );

        offButton.type = 'button';
        onButton.type = 'button';

        function sync() {
            checkbox.checked = value;

            offButton.classList.toggle('sm-selected', !value);
            onButton.classList.toggle('sm-selected', value);

            offButton.setAttribute('aria-pressed', String(!value));
            onButton.setAttribute('aria-pressed', String(value));
        }

        function setState(nextValue) {
            if (value === nextValue) return;

            segment.classList.remove('sm-plugin-seg-go');
            void segment.offsetWidth;
            segment.classList.add('sm-plugin-seg-go');

            value = nextValue;
            onChange(value);
            sync();

            root.dispatchEvent(
                new CustomEvent('hydrogen-toggle', {
                    bubbles: true,
                    detail: { enabled: value }
                })
            );
        }

        offButton.addEventListener('click', () => setState(false));
        onButton.addEventListener('click', () => setState(true));

        segment.append(pill, offButton, onButton);
        root.append(checkbox, segment);

        sync();

        return { root, sync };
    }

    function makeDisplaySetting(key, labelText) {
        const row = el('div', 'sm-plugin-setting-row');
        const label = el('span', 'sm-plugin-color-label', labelText);

        const toggle = makeToggleControl(settings[key], (value) => {
            settings[key] = value;
            saveSettings();
            scheduleRender();
        });

        row.append(label, toggle.root);

        return row;
    }

    // ===== SETTINGS CARD =====
    function createSettings() {
        const card = el('div', 'sm-card');
        card.dataset.hydrogenPlugin = PLUGIN_ID;

        const header = el('div', 'sm-card-head');
        header.classList.add('sm-plugin-header');

        const heading = el('div', 'sm-plugin-heading');
        const title = el('div', 'sm-card-title', 'Lowest Scores');

        const description = el(
            'div',
            'sm-card-desc',
            'Shows the five lowest-scoring players and a role tally.'
        );

        heading.append(title, description);

        const toggle = makeToggleControl(enabled, (value) => {
            enabled = value;
            settings.enabled = value;
            saveSettings();

            if (enabled) {
                start();
                updateClanData();
            } else {
                stop();
            }
        });

        header.append(heading, toggle.root);

        const displaySettings = el('div', 'sm-plugin-settings');

        displaySettings.append(
            makeDisplaySetting('counts', 'Role counts'),
            makeDisplaySetting('lowest', 'Lowest 5 players')
        );

        displaySettings.classList.toggle(
            'sm-plugin-disabled',
            !enabled
        );

        toggle.root.addEventListener('hydrogen-toggle', (event) => {
            displaySettings.classList.toggle(
                'sm-plugin-disabled',
                !event.detail.enabled
            );
        });

        card.append(header, displaySettings);

        return card;
    }

    function addSettings() {
        const pluginsTab = document.getElementById('tab-plugins');
        if (!pluginsTab) return false;

        if (
            pluginsTab.querySelector(
                '[data-hydrogen-plugin="' + PLUGIN_ID + '"]'
            )
        ) {
            return true;
        }

        pluginsTab.appendChild(createSettings());
        return true;
    }

    // ===== START =====
    function start() {
        if (!enabled) return;

        state.stopped = false;

        if (!state.observer) setupObserver();

        updateClanData();
        render();

        console.log('[LowestScores] Plugin loaded.');
    }

    function startObserver() {
        if (settingsObserver) return;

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

    window.__lowestScoresPlugin = {
        state,
        render,
        stop,
        updateClanData
    };

    if (document.body) {
        if (!addSettings()) startObserver();
        start();
    } else {
        document.addEventListener('DOMContentLoaded', () => {
            if (!addSettings()) startObserver();
            start();
        }, { once: true });
    }
})();
