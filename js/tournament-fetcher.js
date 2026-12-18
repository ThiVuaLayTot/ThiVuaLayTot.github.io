/* Loads and renders final standings for each tournament. */
(() => {
'use strict';

const common = window.TVLTTournamentCommon;
if (!common) {
    console.error('tournament-table.js chưa được nạp; không thể hiển thị bảng giải đấu.');
    return;
}
const {
    CHESS_COM_URL, DEFAULT_AVATAR, TOP_PLAYERS, VARIANTS,
    escapeHTML, safeHttpUrl, iconHTML, getRankBadge, formatAccountBadge, formatTimeControl,
    formatTimestamp, calculateDuration, formatTournamentType,
    createAvatarLoader, createModalManager, profileUrl, resolveSiteUrl, LICHESS_URL,
    loadTournamentData
} = common;

const COLUMN_COUNT = 4 + TOP_PLAYERS;

const SPECIAL_PLAYERS = new Map([
    ['m_dinhhoangviet', 'M-DinhHoangViet'],
    ['tungjohn_playing_chess', 'M-DinhHoangViet'],
    ['thangthukquantrong', 'thangthukquantrong'],
    ['manh_duy', 'ManhDuy19']
]);

const TABLE_HTML = '<div class="table"><table class="styled-table" id="tournament-results-table"><thead><tr><th class="name-tour">Giải đấu</th><th class="organization-day">Thời gian bắt đầu</th><th class="rules">Thể lệ</th><th class="players-count">Kỳ thủ</th><th class="winner">🥇 Hạng 1</th><th class="winner">🥈 Hạng 2</th><th class="winner">🥉 Hạng 3</th><th class="winner">🎖️ Hạng 4</th><th class="winner">🏅 Hạng 5</th><th class="winner">⭐ Hạng 6</th></tr></thead><tbody id="tournament-tbody"><tr class="not-match" style="display:none"><td colspan="10" class="table-empty-state">Không tìm thấy kết quả nào phù hợp.</td></tr></tbody></table></div><br><br><hr>';

const SKELETON_ROW_HTML = `
    <td><div class="skeleton skeleton-text" style="width: 80%;"></div></td>
    <td><div class="skeleton skeleton-text" style="width: 70%;"></div></td>
    <td><div class="skeleton skeleton-text" style="width: 90%;"></div></td>
    <td><div class="skeleton skeleton-text" style="width: 30px; margin: auto;"></div></td>` +
    `<td><div class="post-user-component"><div class="skeleton skeleton-avatar"></div>
                    <div class="post-user-details"><div class="skeleton skeleton-text" style="width: 70px;"></div>
                    <div class="skeleton skeleton-text" style="width: 40px;"></div></div></div></td>`.repeat(TOP_PLAYERS);

const modal = createModalManager();

const playerStore = new Map();

function getPlayerEntry(provider, username) {
    const key = `${provider}:${username.toLowerCase()}`;
    let entry = playerStore.get(key);
    if (!entry) {
        entry = { avatar: DEFAULT_AVATAR, status: 'N/A', breakdown: [], tourIds: new Set() };
        playerStore.set(key, entry);
    }
    return entry;
}

function addPlayerResult(provider, username, result) {
    const entry = getPlayerEntry(provider, username);
    if (entry.tourIds.has(result.tourId)) return;
    entry.tourIds.add(result.tourId);
    entry.breakdown.push(result);
}

function setPlayerProfile(provider, username, avatar, status) {
    const entry = getPlayerEntry(provider, username);
    entry.avatar = avatar || entry.avatar;
    entry.status = status || entry.status;
}

function showPlayerModal(username, provider = 'chesscom') {
    const entry = playerStore.get(`${provider}:${username.toLowerCase()}`);
    if (!entry) {
        modal.show(username, `<div class="calendar-wrapper" style="padding: 20px;">
                    <div style="text-align: center;">
                        <p>Đang tải dữ liệu...</p>
                    </div>
                </div>`);
        return;
    }

    const safeUsername = escapeHTML(username);
    const safeAvatar = escapeHTML(safeHttpUrl(entry.avatar, DEFAULT_AVATAR));
    const memberUrl = profileUrl(provider, username);
    const badgeHTML = formatAccountBadge(entry.status);

    const rows = entry.breakdown.map(item => {
        const variant = VARIANTS[item.variant?.toLowerCase()] || {};
        const variantIcon = variant.icon ? iconHTML(resolveSiteUrl(variant.icon)) : '';
        const variantName = variant.name || item.variant || 'N/A';
        return `<tr>
                    <td>
                        <a href="${escapeHTML(safeHttpUrl(item.url))}" target="_blank" rel="noopener noreferrer" style="color: var(--cyan-300); text-decoration: none; font-weight: 500;">
                            ${escapeHTML(item.tourName)}
                        </a>
                        <div style="font-size: 0.85em; color: var(--neutral-300); margin-top: 3px;">
                            ${formatTimestamp(item.startTime)}
                        </div>
                    </td>
                    <td style="text-align: center; font-weight: 600; font-size: 0.95em;">
                        ${getRankBadge(item.rank)}
                    </td>
                    <td style="text-align: center; font-size: 0.9em;">
                        <div><span class="tournament-format-tc">${formatTimeControl(item.timeControl, item.timeClass)}</span></div>
                        <div>${escapeHTML(variantName)} ${variantIcon}</div>
                        <div>${escapeHTML(item.format)}</div>
                    </td>
                    <td style="text-align: center; color: var(--green-400); font-weight: bold; font-size: 1.05em;">
                        ${escapeHTML(item.points)}
                    </td>
                </tr>`;
    }).join('');

    const html = `<div class="calendar-wrapper">
                <div style="text-align: center; margin-bottom: 20px;">
                    <img src="${safeAvatar}" style="width: 80px; height: 80px; border-radius: 50%; margin-bottom: 10px; border: 2px solid var(--cyan-300);" alt="${safeUsername}">
                    <h3 style="margin: 10px 0 5px 0;"><a href="${memberUrl}" target="_blank" rel="noopener noreferrer">${safeUsername}</a></h3>
                    ${badgeHTML ? `<div style="margin-top: 5px;">${badgeHTML}</div>` : ''}
                </div>

                <div class="score-detail-table-scroll">
                    <table class="styled-table score-detail-table">
                    <thead>
                        <tr>
                            <th>Giải Đấu</th>
                            <th style="text-align: center;">Thành tích</th>
                            <th style="text-align: center;">Thể lệ</th>
                            <th style="text-align: center;">Điểm</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                    </table>
                </div>
            </div>`;

    modal.show(`Lịch sử lọt top 6 của ${username}`, html);
}

function showCustomVariantModal(setup) {
    modal.show('Thế cờ ban đầu', `<div class="calendar-wrapper" style="padding: 20px; color: var(--neutral-100); word-break: break-all;">Xem thế cờ: <a href="https://lichess.org/analysis/${encodeURIComponent(setup)}" target="_blank" rel="noopener noreferrer">${escapeHTML(setup)}</a></div>`);
}

function getStoredProfile(profiles, provider, username) {
    const key = `${provider}:${username.toLowerCase()}`;
    if (profiles[key]) return profiles[key];
    if (provider === 'chesscom') {
        for (const [source, display] of SPECIAL_PLAYERS) {
            if (display.toLowerCase() === username.toLowerCase() && profiles[`chesscom:${source}`]) {
                return profiles[`chesscom:${source}`];
            }
        }
    }
    return { avatar: '', status: 'N/A' };
}

function formatVariantLink(variant, setup) {
    const config = VARIANTS[variant.toLowerCase()] || { name: variant, url: '/terms', icon: '/bundles/web/images/icons/smileys/2x/board.png' };
    const icon = iconHTML(resolveSiteUrl(config.icon));
    if (setup) {
        return `<br><a href="#" class="custom-variant-link" data-setup="${escapeHTML(setup)}">${escapeHTML(config.name)} ${icon}</a><br>`;
    }
    return `<br><a href="${escapeHTML(safeHttpUrl(resolveSiteUrl(config.url)))}" target="_blank" rel="noopener noreferrer">${escapeHTML(config.name)} ${icon}</a><br>`;
}

function renderPlayerCell(username, points, tour, rank) {
    if (!username) return '<td style="color:var(--primary-warning)">Giải chưa kết thúc!</td>';

    const provider = tour.provider;
    const displayName = provider === 'chesscom' ? SPECIAL_PLAYERS.get(username.toLowerCase()) || username : username;
    addPlayerResult(provider, displayName, { ...tour, points, rank: rank || 0 });

    const safeUsername = escapeHTML(displayName);
    const memberUrl = profileUrl(provider, displayName);

    return `<td class="player-cell clickable-player" data-username="${safeUsername}" data-player-username="${safeUsername}" data-provider="${provider}" data-points="${escapeHTML(points)}" style="cursor: pointer;">
            <div class="post-user-component">
                <div class="cc-avatar-component post-user-avatar">
                    <img class="cc-avatar-img" src="${DEFAULT_AVATAR}" loading="lazy" height="50" width="50" alt="${safeUsername}">
                </div>
                <div class="post-user-details">
                    <div class="user-tagline-component">
                        <a class="user-username-component user-tagline-username" href="${memberUrl}" target="_blank" rel="noopener noreferrer">${safeUsername}</a>
                    </div>
                    <div class="post-user-status">
                        <span class="score-display" style="font-weight: bold;">${escapeHTML(points)} ĐIỂM</span>
                        <span class="player-status-icon"></span>
                    </div>
                </div>
            </div>
        </td>`;
}

const PLATFORM_ICONS = Object.freeze({
    chesscom: '<img class="platform-icon" src="https://chess.com/bundles/web/favicons/favicon.5d6cb047.svg" title="Được tổ chức trên Chess.com"/>',
    lichess: '<img class="platform-icon" src="https://lichess1.org/assets/______2/flair/img/activity.lichess.webp" title="Được tổ chức trên Lichess"/>'
});

function renderTournamentCells(id, data, meta, topPlayers, provider = 'chesscom') {
    const isArena = meta.arena ?? meta.rounds === 1;
    const duration = isArena ? calculateDuration(meta.startTime, meta.endTime) : '';
    const tour = {
        provider,
        tourId: id,
        tourName: data.name || 'Unknown',
        url: data.url || (provider === 'lichess' ? `${LICHESS_URL}/${meta.arena ? 'tournament' : 'swiss'}/${id}` : `${CHESS_COM_URL}/tournament/${id}`),
        variant: meta.variant,
        timeControl: meta.timeControl,
        timeClass: meta.timeClass,
        playersCount: meta.playersCount,
        startTime: meta.startTime,
        format: isArena ? `Đấu trường Arena ${duration}` : `Hệ Thụy Sĩ ${meta.rounds} vòng`
    };

    const fallbackUrl = provider === 'lichess'
        ? `${LICHESS_URL}/${isArena ? 'tournament' : 'swiss'}/${encodeURIComponent(id)}`
        : `${CHESS_COM_URL}/tournament/${encodeURIComponent(id)}`;
    const tournamentUrl = escapeHTML(safeHttpUrl(data.url, fallbackUrl));
    const staleNotice = data.stale
        ? '<span class="tournament-stale-label" style="margin-left:6px;color:var(--yellow-400,#f59e0b);font-size:.78em;font-weight:600;">Dữ liệu cũ</span>'
        : '';
    let html = `<td><a class="tournament-name-link" href="${tournamentUrl}" target="_blank" rel="noopener noreferrer">${escapeHTML(tour.tourName)}&nbsp;${PLATFORM_ICONS[provider] || ''}</a>${staleNotice}</td>
                    <td>${formatTimestamp(meta.startTime)}</td>
                    <td><span class="tournament-format-tc">${formatTimeControl(meta.timeControl, meta.timeClass)}</span>${formatVariantLink(meta.variant, meta.setup)}${formatTournamentType(meta.rounds, duration, true, isArena)}</td>
                    <td class="players-count">${meta.playersCount}</td>`;

    for (let rank = 0; rank < TOP_PLAYERS; rank++) {
        const player = topPlayers[rank];
        html += renderPlayerCell(player?.username, player?.points || 0, tour, rank + 1);
    }
    return html;
}

function createSkeletonRows(count) {
    const fragment = document.createDocumentFragment();
    const rows = Array.from({ length: count }, (_, index) => {
        const row = document.createElement('tr');
        row.className = 'skeleton-row';
        row.innerHTML = SKELETON_ROW_HTML;
        row.setAttribute('data-sort-order', String(index));
        fragment.appendChild(row);
        return row;
    });
    return { rows, fragment };
}

function markRowFailed(row, label, reason = `Không thể tải giải đấu ${label}.`) {
    row.className = 'results-row-error';
    row.innerHTML = `<td colspan="${COLUMN_COUNT}" class="table-empty-state">${escapeHTML(reason)}</td>`;
}

const searchTable = () => window.searchTable?.();

async function init(type = 'tvlt', containerId = 'tournament-table') {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '<div class="loading">Đang tải dữ liệu giải đấu...</div>';

    let payload;
    try {
        payload = await loadTournamentData();
    } catch (error) {
        container.innerHTML = `<div class="error">${escapeHTML(error.message || 'Không thể tải dữ liệu giải đấu.')}</div>`;
        const icon = document.getElementById('statusIcon');
        if (icon) {
            icon.className = 'bx bx-x';
            icon.style.color = 'var(--color-danger)';
        }
        return;
    }

    const eventData = payload.events[type];
    const tournaments = Array.isArray(eventData?.tournaments) ? eventData.tournaments : [];
    if (!eventData || !Array.isArray(eventData.tournaments)) {
        container.innerHTML = '<div class="error">Không tìm thấy dữ liệu cho nhóm giải này.</div>';
        return;
    }
    if (!tournaments.length) {
        container.innerHTML = '<div class="error">Chưa có dữ liệu giải đấu.</div>';
        return;
    }

    container.innerHTML = TABLE_HTML;
    window.loadTournamentFiltersFromURL?.();
    const tbody = document.getElementById('tournament-tbody');
    const currentTournament = document.getElementById('current-tournament');
    const { rows: placeholders, fragment } = createSkeletonRows(tournaments.length);
    tbody.appendChild(fragment);

    modal.bind();
    tbody.addEventListener('click', event => {
        const playerCell = event.target.closest('.clickable-player');
        if (playerCell) {
            showPlayerModal(playerCell.dataset.username, playerCell.dataset.provider);
            return;
        }
        const variantLink = event.target.closest('.custom-variant-link');
        if (variantLink) {
            event.preventDefault();
            showCustomVariantModal(variantLink.dataset.setup);
        }
    });

    const profiles = eventData.profiles || {};
    const loadAvatars = createAvatarLoader(
        (username, provider) => Promise.resolve(getStoredProfile(profiles, provider, username)),
        ({ username, provider, avatar, status }) => setPlayerProfile(provider, username, avatar, status)
    );

    const records = tournaments.map((tour, index) => ({ tour, index }));
    records.forEach(({ tour, index }) => {
        const row = placeholders[index];
        const meta = tour.meta || {};
        row.setAttribute('data-start-time', String(meta.startTime || 0));
        row.setAttribute('data-players-count', String(meta.playersCount || 0));
        row.setAttribute('data-time-class', String(meta.timeClass || ''));
        row.setAttribute('data-variant', String(meta.variant || '').toLowerCase());
        row.setAttribute('data-format', (meta.arena ?? Number(meta.rounds) === 1) ? 'arena' : 'swiss');
        row.setAttribute('data-provider', tour.provider || 'chesscom');
    });

    window.sortTournamentRows?.();
    searchTable();

    let successCount = 0;
    let completedCount = 0;
    for (const { tour, index } of records) {
        const row = placeholders[index];
        const provider = tour.provider || 'chesscom';
        const data = tour.data || {};
        const meta = {
            arena: Boolean(tour.meta?.arena ?? Number(tour.meta?.rounds) === 1),
            rounds: Number(tour.meta?.rounds || 0),
            variant: tour.meta?.variant || 'standard',
            setup: tour.meta?.setup || null,
            startTime: Number(tour.meta?.startTime || 0),
            endTime: Number(tour.meta?.endTime || 0),
            playersCount: Number(tour.meta?.playersCount || 0),
            timeControl: tour.meta?.timeControl || '3+0',
            timeClass: tour.meta?.timeClass || 'classical'
        };
        const topPlayers = Array.isArray(tour.topPlayers) ? tour.topPlayers : [];

        if (tour.error || !tour.id || !Array.isArray(tour.topPlayers)) {
            markRowFailed(row, tour.id || 'không xác định', tour.error || 'Dữ liệu giải đấu không hợp lệ.');
        } else {
            row.innerHTML = renderTournamentCells(
                tour.id,
                tour.stale ? { ...data, stale: true } : data,
                meta,
                topPlayers,
                provider
            );
            if (tour.stale) row.dataset.stale = 'true';
            row.setAttribute('data-start-time', String(meta.startTime));
            row.setAttribute('data-players-count', String(meta.playersCount));
            row.setAttribute('data-time-class', meta.timeClass);
            row.setAttribute('data-variant', meta.variant.toLowerCase());
            row.setAttribute('data-format', meta.arena ? 'arena' : 'swiss');
            row.setAttribute('data-provider', provider);
            row.className = 'results-row-enter';
            successCount++;
            loadAvatars(row);
        }

        completedCount++;
        if (currentTournament) currentTournament.textContent = `${completedCount}/${tournaments.length}`;
        window.sortTournamentRows?.();
        searchTable();
        if (completedCount % 5 === 0) {
            await new Promise(resolve => window.requestAnimationFrame(resolve));
        }
    }

    searchTable();
    const icon = document.getElementById('statusIcon');
    if (icon) {
        const allLoaded = successCount === tournaments.length && eventData.status !== 'partial';
        icon.style.color = allLoaded ? 'var(--primary-success)' : 'var(--color-danger)';
        icon.className = allLoaded ? 'bx bx-check' : 'bx bx-x';
    }
}

function initAll() {
    document.querySelectorAll('[data-fetch-tournament]').forEach(container => {
        init(container.dataset.fetchTournament, container.id);
    });
}

if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', initAll);
else initAll();
})();
