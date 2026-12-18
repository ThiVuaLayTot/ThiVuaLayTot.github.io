/* Shared navigation, search, scroll and page-progress behavior. */
(function () {
    "use strict";

    if (window.TVLTProgress) return;

    const SHOW_DELAY_MS = 150;
    const FINISH_HOLD_MS = 260;
    const FADE_DURATION_MS = 320;
    const TICK_MS = 120;
    const TASK_EASE_MS = 1400;
    const TASK_PARTIAL_CAP = 0.9;
    const MAX_UNTIL_SETTLED = 0.95;

    const tasks = new Map();
    let nextId = 1;
    let completedTasks = 0;
    let progress = 0;
    let visible = false;
    let tickTimer = null;
    let showTimer = null;
    let finishTimer = null;
    let container = null;
    let bar = null;
    let renderedPercent = -1;
    let renderedVisible = null;

    function getElements() {
        if (!container) container = document.getElementById("page-progress");
        if (container && !bar) bar = container.querySelector(".page-progress-bar");
        return Boolean(container && bar);
    }

    function render() {
        if (!getElements()) return;
        const percent = Math.round(progress * 100);
        if (percent !== renderedPercent) {
            bar.style.width = percent + "%";
            container.setAttribute("aria-valuenow", String(percent));
            renderedPercent = percent;
        }
        if (visible !== renderedVisible) {
            container.classList.toggle("is-active", visible);
            container.setAttribute("aria-hidden", visible ? "false" : "true");
            renderedVisible = visible;
        }
    }

    function estimateProgress() {
        const pending = tasks.size;
        if (pending === 0) return 1;

        const now = performance.now();
        let partial = 0;

        tasks.forEach(function (task) {
            const eased = TASK_PARTIAL_CAP * (1 - Math.exp(-(now - task.startedAt) / TASK_EASE_MS));
            const estimate = task.fixedProgress === null
                ? eased
                : Math.max(eased * 0.5, Math.min(task.fixedProgress, TASK_PARTIAL_CAP));
            partial += estimate;
        });

        return Math.min(
            (completedTasks + partial) / (completedTasks + pending),
            MAX_UNTIL_SETTLED
        );
    }

    function tick() {
        // New requests may join a cycle, but the visible value never moves backward.
        progress = Math.max(progress, estimateProgress());
        render();
    }

    function resetCycle() {
        window.clearTimeout(finishTimer);
        finishTimer = null;
        completedTasks = 0;
        progress = 0;
        visible = false;

        if (getElements()) {
            bar.style.transition = "none";
            bar.style.width = "0%";
            void bar.offsetWidth;
            bar.style.transition = "";
        }

        renderedPercent = -1;
        renderedVisible = null;
        render();
    }

    function startCycleIfNeeded() {
        if (tickTimer !== null) return;

        if (progress >= 1 || finishTimer !== null) resetCycle();

        tickTimer = window.setInterval(tick, TICK_MS);
        showTimer = window.setTimeout(function () {
            showTimer = null;
            visible = true;
            tick();
        }, SHOW_DELAY_MS);
    }

    function finishCycle() {
        window.clearInterval(tickTimer);
        tickTimer = null;

        if (showTimer !== null) {
            window.clearTimeout(showTimer);
            showTimer = null;
            resetCycle();
            return;
        }

        progress = 1;
        render();

        finishTimer = window.setTimeout(function () {
            visible = false;
            render();
            finishTimer = window.setTimeout(resetCycle, FADE_DURATION_MS);
        }, FINISH_HOLD_MS);
    }

    function begin(fixedProgress) {
        const id = nextId++;
        tasks.set(id, {
            startedAt: performance.now(),
            fixedProgress: typeof fixedProgress === "number" ? fixedProgress : null
        });
        startCycleIfNeeded();
        return id;
    }

    function end(id) {
        if (!tasks.delete(id)) return;

        completedTasks += 1;

        if (tasks.size === 0) finishCycle();
        else tick();
    }

    function track(promise) {
        const id = begin();
        Promise.resolve(promise).then(
            function () { end(id); },
            function () { end(id); }
        );
        return promise;
    }

    function trackResponseBody(response, id) {
        if (!response || !response.body || typeof response.body.getReader !== "function") {
            end(id);
            return;
        }

        const contentType = response.headers && response.headers.get("content-type");
        if (contentType && /text\/event-stream/i.test(contentType)) {
            end(id);
            return;
        }

        let reader;
        try {
            // Read a clone so the caller can still consume the original Response.
            const clone = response.clone();
            if (!clone.body || typeof clone.body.getReader !== "function") {
                end(id);
                return;
            }
            reader = clone.body.getReader();
        } catch (error) {
            // Fall back to tracking the request until response headers arrive.
            end(id);
            return;
        }

        (async function consumeBody() {
            try {
                while (true) {
                    const result = await reader.read();
                    if (result.done) break;
                }
            } catch (error) {
                // Aborts and stream failures still settle the loading task.
            } finally {
                try { reader.releaseLock(); } catch (error) {}
                end(id);
            }
        })();
    }

    const nativeFetch = window.fetch;
    if (typeof nativeFetch === "function") {
        window.fetch = function () {
            const id = begin();
            let request;

            try {
                request = nativeFetch.apply(this, arguments);
            } catch (error) {
                end(id);
                throw error;
            }

            Promise.resolve(request).then(
                function (response) { trackResponseBody(response, id); },
                function () { end(id); }
            );

            return request;
        };
    }

    if (document.readyState !== "complete") {
        const pageTask = begin(0.25);
        const stages = { loading: 0.25, interactive: 0.65 };

        function updateDocumentProgress() {
            if (document.readyState === "complete") {
                end(pageTask);
                document.removeEventListener("readystatechange", updateDocumentProgress);
                return;
            }

            const task = tasks.get(pageTask);
            if (task) task.fixedProgress = stages[document.readyState] || task.fixedProgress;
        }

        document.addEventListener("readystatechange", updateDocumentProgress);
        window.addEventListener("load", function () { end(pageTask); }, { once: true });
    }

    window.TVLTProgress = {
        begin: begin,
        end: end,
        track: track
    };
})();

(() => {
"use strict";

const byId = (id) => document.getElementById(id);
const mobileNavQuery = window.matchMedia("(max-width: 1024px)");
const isMobileNav = () => mobileNavQuery.matches;

function removeVietnameseTones(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[đĐ]/g, (character) => (character === "đ" ? "d" : "D"))
        .toLowerCase()
        .trim();
}
window.removeVietnameseTones = removeVietnameseTones;

/* Image error events do not bubble, so this handler uses capture. */
document.addEventListener("error", (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.dataset.fallbackSrc ||
        image.dataset.fallbackAttempted === "true") return;
    image.dataset.fallbackAttempted = "true";
    image.src = image.dataset.fallbackSrc;
}, true);

function onReady(callback) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", callback, { once: true });
    else callback();
}

const visibilityObservers = new Map();
function revealWhenVisible(elements, threshold) {
    if (!elements.length) return;
    if (!("IntersectionObserver" in window)) {
        elements.forEach((element) => element.classList.add("is-visible"));
        return;
    }

    let observer = visibilityObservers.get(threshold);
    if (!observer) {
        observer = new IntersectionObserver((entries, currentObserver) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add("is-visible");
                currentObserver.unobserve(entry.target);
            });
        }, { threshold });
        visibilityObservers.set(threshold, observer);
    }
    elements.forEach((element) => observer.observe(element));
}

const DROPDOWN_POINTER_CLOSE_DELAY_MS = 160;
const DROPDOWN_FOCUS_CLOSE_DELAY_MS = 100;

function initializeNavigation() {
    const menuButton = byId("mobile-menu-btn");
    const mobileNav = byId("mobile-nav-menu");
    const menuIcon = byId("mobile-menu-icon");
    const dropdowns = Array.from(document.querySelectorAll(".section.dropdown"));
    let closeTimer = 0;

    function cancelDropdownClose() {
        if (!closeTimer) return;
        window.clearTimeout(closeTimer);
        closeTimer = 0;
    }

    function setDropdownState(dropdown, open) {
        const trigger = dropdown.querySelector(".dropdown-trigger");
        dropdown.classList.toggle("active", open);
        if (trigger) trigger.setAttribute("aria-expanded", String(open));
        if (open) delete dropdown.dataset.escapeClosed;
    }

    function closeDropdowns() {
        cancelDropdownClose();
        dropdowns.forEach((dropdown) => setDropdownState(dropdown, false));
    }

    function setMobileNavOpen(open) {
        mobileNav.classList.toggle("active", open);
        menuButton.setAttribute("aria-expanded", String(open));
        menuButton.setAttribute("aria-label", open ? "Đóng menu điều hướng" : "Mở menu điều hướng");
        document.documentElement.classList.toggle("nav-open", open);
        document.body.classList.toggle("nav-open", open);
        if (!open) closeDropdowns();
        if (menuIcon) {
            menuIcon.classList.toggle("bx-x", open);
            menuIcon.classList.toggle("bx-menu", !open);
        }
    }

    function closeMobileNav({ restoreFocus = false } = {}) {
        if (!mobileNav || !menuButton) return;
        setMobileNavOpen(false);
        if (restoreFocus) menuButton.focus();
    }

    menuButton?.addEventListener("click", () => {
        if (!mobileNav || !isMobileNav()) return;
        setMobileNavOpen(!mobileNav.classList.contains("active"));
    });

    function scheduleDropdownClose(dropdown, delay) {
        cancelDropdownClose();
        closeTimer = window.setTimeout(() => {
            closeTimer = 0;
            if (!dropdown.matches(":hover") && !dropdown.contains(document.activeElement)) {
                delete dropdown.dataset.escapeClosed;
                setDropdownState(dropdown, false);
            }
        }, delay);
    }

    // Trên desktop: mở khi trỏ/focus vào, trừ khi người dùng vừa chủ động đóng bằng Esc/click.
    function openDropdownOnDesktop(dropdown) {
        if (isMobileNav()) return;
        closeDropdowns();
        if (dropdown.dataset.escapeClosed !== "true") setDropdownState(dropdown, true);
    }

    dropdowns.forEach((dropdown) => {
        const trigger = dropdown.querySelector(".dropdown-trigger");
        if (!trigger) return;

        trigger.addEventListener("click", (event) => {
            event.preventDefault();
            const shouldOpen = !dropdown.classList.contains("active");

            closeDropdowns();
            setDropdownState(dropdown, shouldOpen);

            if (!shouldOpen && !isMobileNav()) {
                dropdown.dataset.escapeClosed = "true";
                trigger.blur();
            }
        });

        dropdown.addEventListener("pointerenter", () => openDropdownOnDesktop(dropdown));
        dropdown.addEventListener("focusin", () => openDropdownOnDesktop(dropdown));
        dropdown.addEventListener("pointerleave", () => {
            if (!isMobileNav()) scheduleDropdownClose(dropdown, DROPDOWN_POINTER_CLOSE_DELAY_MS);
        });
        dropdown.addEventListener("focusout", (event) => {
            if (isMobileNav() || dropdown.contains(event.relatedTarget)) return;
            scheduleDropdownClose(dropdown, DROPDOWN_FOCUS_CLOSE_DELAY_MS);
        });
    });

    document.addEventListener("click", (event) => {
        if (isMobileNav() && mobileNav?.classList.contains("active")) {
            if (mobileNav.contains(event.target) || menuButton?.contains(event.target)) return;
            closeMobileNav();
            return;
        }
        if (!dropdowns.some((dropdown) => dropdown.contains(event.target))) closeDropdowns();
    });

    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;

        const openDropdown = dropdowns.find((dropdown) => dropdown.classList.contains("active"));
        if (openDropdown) {
            setDropdownState(openDropdown, false);
            openDropdown.dataset.escapeClosed = "true";
            openDropdown.querySelector(".dropdown-trigger")?.focus();
            return;
        }
        if (mobileNav?.classList.contains("active")) closeMobileNav({ restoreFocus: true });
    });

    let lastViewportWidth = window.innerWidth;
    window.addEventListener("resize", () => {
        // Trình duyệt mobile bắn "resize" khi thanh địa chỉ ẩn/hiện lúc cuộn;
        // chỉ phản ứng khi chiều rộng thật sự đổi để không đóng menu giữa chừng.
        if (window.innerWidth === lastViewportWidth) return;
        lastViewportWidth = window.innerWidth;
        closeDropdowns();
        if (!isMobileNav()) closeMobileNav();
    });

    mobileNav?.addEventListener("click", (event) => {
        if (event.target.closest("a") && isMobileNav()) closeMobileNav();
    });

    markCurrentRoute(mobileNav, dropdowns);
    return { mobileNav, closeMobileNav };
}

function normalizePath(path) {
    return path.replace(/\/+$/, "") || "/";
}

function markCurrentRoute(mobileNav, dropdowns) {
    if (!mobileNav) return;

    const currentPath = normalizePath(window.location.pathname.toLowerCase());
    const currentHash = window.location.hash;
    const links = Array.from(document.querySelectorAll(".page-header .nav-link, .page-header .dropdown-menu a"));

    links.forEach((link) => {
        link.classList.remove("nav-link--active");
        link.removeAttribute("aria-current");
    });
    dropdowns.forEach((dropdown) => dropdown.classList.remove("has-current"));

    const candidates = links
        .map((link) => ({ link, url: new URL(link.href, window.location.origin) }))
        .filter(({ url }) => {
            if (url.origin !== window.location.origin) return false;

            const linkPath = normalizePath(url.pathname.toLowerCase());
            if (url.hash && url.hash !== currentHash) return false;
            if (linkPath === "/" && currentPath !== "/") return false;

            return currentPath === linkPath || (linkPath !== "/" && currentPath.startsWith(linkPath + "/"));
        })
        .map((candidate) => ({
            ...candidate,
            score: normalizePath(candidate.url.pathname).length +
                (candidate.url.hash && candidate.url.hash === currentHash ? 10000 : 0)
        }))
        .sort((a, b) => b.score - a.score);

    const activeLink = candidates[0]?.link;
    if (!activeLink) return;

    activeLink.classList.add("nav-link--active");
    activeLink.setAttribute("aria-current", "page");
    activeLink.closest(".section.dropdown")?.classList.add("has-current");
}

const BACK_TO_TOP_THRESHOLD_PX = 100;
const TIMELINE_ANCHOR_RATIO = 0.7;
const TIMELINE_ITEM_VISIBLE_THRESHOLD = 0.18;

function initializeScrollEffects() {
    const backToTop = byId("back-to-top");
    const timeline = document.querySelector(".timeline");
    let backToTopShown = false;
    let lastTimelineProgress = "";

    function handleScrollEffects() {
        const scrollTop = window.scrollY || document.documentElement.scrollTop;

        const shouldShow = scrollTop > BACK_TO_TOP_THRESHOLD_PX;
        if (backToTop && shouldShow !== backToTopShown) {
            backToTopShown = shouldShow;
            backToTop.classList.toggle("show", shouldShow);
        }

        if (!timeline) return;
        const rect = timeline.getBoundingClientRect();
        const windowHeight = window.innerHeight;
        if (rect.top >= windowHeight || rect.bottom <= 0) return;

        const percent = ((windowHeight * TIMELINE_ANCHOR_RATIO - rect.top) / (rect.bottom - rect.top)) * 100;
        const progress = Math.min(Math.max(percent, 0), 100) + "%";
        if (progress !== lastTimelineProgress) {
            lastTimelineProgress = progress;
            timeline.style.setProperty("--timeline-progress", progress);
        }
    }

    // Gộp các sự kiện scroll thành một lần xử lý mỗi khung hình.
    let frameQueued = false;
    window.addEventListener("scroll", () => {
        if (frameQueued) return;
        frameQueued = true;
        window.requestAnimationFrame(() => {
            frameQueued = false;
            handleScrollEffects();
        });
    }, { passive: true });
    window.addEventListener("load", handleScrollEffects);

    backToTop?.addEventListener("click", () => {
        document.body.scrollTop = 0;
        document.documentElement.scrollTop = 0;
    });

    revealWhenVisible(Array.from(document.querySelectorAll("[data-timeline-item]")), TIMELINE_ITEM_VISIBLE_THRESHOLD);
}

const SEARCH_MAX_RESULTS = 15;
const SEARCH_DEBOUNCE_MS = 140;
const SEARCH_SUMMARY_MAX_CHARS = 140;
const SEARCH_MODAL_HTML = `
        <div id="search-modal" class="search-modal-overlay" aria-hidden="true">
            <section class="search-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="global-search-title">
                <div class="search-modal-header">
                    <span class="bx bx-search search-icon" aria-hidden="true"></span>
                    <div class="search-modal-field">
                        <label id="global-search-title" class="visually-hidden" for="global-search-input">Tìm kiếm trên website</label>
                        <input type="search" id="global-search-input" placeholder="Tìm kiếm bài viết, giải đấu..." autocomplete="off">
                        <small>Ctrl+K để mở · Esc để đóng</small>
                    </div>
                    <button type="button" id="close-search-modal" class="close-search-btn" aria-label="Đóng tìm kiếm"><span class="bx bx-x" aria-hidden="true"></span></button>
                </div>
                <p id="global-search-status" class="visually-hidden" role="status" aria-live="polite"></p>
                <div id="global-search-results" class="search-modal-results" role="list" aria-label="Kết quả tìm kiếm"></div>
            </section>
        </div>`;

function scoreSearchItem(normalizedFields, query, terms) {
    const hasAll = (text) => terms.every((term) => text.includes(term));
    let score = 0;
    if (normalizedFields.title.startsWith(query)) score += 5;
    else if (hasAll(normalizedFields.title)) score += 4;
    if (hasAll(normalizedFields.summary)) score += 2;
    if (hasAll(normalizedFields.content)) score += 1;
    if (hasAll(normalizedFields.tags) || hasAll(normalizedFields.category)) score += 2;
    return score;
}

const compareSearchMatches = (a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, "vi");

function insertTopMatch(matches, candidate, limit) {
    let low = 0;
    let high = matches.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (compareSearchMatches(candidate, matches[middle]) < 0) high = middle;
        else low = middle + 1;
    }
    if (low >= limit) return;
    matches.splice(low, 0, candidate);
    if (matches.length > limit) matches.pop();
}

function parseSearchIndex(entries) {
    return entries
        .map((entry) => ({
            title: String(entry.title || "").trim(),
            link: String(entry.url || entry.link || "").trim(),
            summary: String(entry.summary || ""),
            content: String(entry.content || ""),
            category: String(entry.category || ""),
            tags: Array.isArray(entry.tags) ? entry.tags.map(String).join(" ") : String(entry.tags || "")
        }))
        .filter((item) => item.title && item.link)
        // Chuẩn hoá mọi trường tìm kiếm đúng một lần khi nạp chỉ mục của Jekyll.
        .map((item) => ({
            ...item,
            normalized: {
                title: removeVietnameseTones(item.title),
                summary: removeVietnameseTones(item.summary),
                content: removeVietnameseTones(item.content),
                category: removeVietnameseTones(item.category),
                tags: removeVietnameseTones(item.tags)
            }
        }));
}

function createSearchResultRow(item) {
    const row = document.createElement("div");
    row.setAttribute("role", "listitem");
    const link = document.createElement("a");
    link.className = "search-result-item";
    link.href = item.link;
    const title = document.createElement("h4");
    title.textContent = item.title;
    const summary = document.createElement("p");
    const description = item.summary || item.content || "";
    summary.textContent = description.length > SEARCH_SUMMARY_MAX_CHARS
        ? description.slice(0, SEARCH_SUMMARY_MAX_CHARS - 3) + "…"
        : description;
    link.append(title, summary);
    row.appendChild(link);
    return row;
}

function initializeGlobalSearch({ mobileNav, closeMobileNav }) {
    const trigger = byId("open-search-btn");
    if (!trigger || byId("search-modal")) return;

    document.body.insertAdjacentHTML("beforeend", SEARCH_MODAL_HTML);

    const modal = byId("search-modal");
    const closeButton = byId("close-search-modal");
    const input = byId("global-search-input");
    const results = byId("global-search-results");
    const statusElement = byId("global-search-status");
    if (!modal || !closeButton || !input || !results) return;

    let searchTimer = 0;
    let index = [];
    let indexReady = false;
    let indexPromise = null;
    let previousOverflow = "";

    const setStatus = (text) => {
        if (statusElement) statusElement.textContent = text;
    };

    function showMessage(message) {
        const paragraph = document.createElement("p");
        paragraph.className = "search-no-results";
        paragraph.textContent = message;
        results.replaceChildren(paragraph);
        setStatus(message);
    }

    function renderResults(query) {
        const normalized = removeVietnameseTones(query);
        if (!normalized) {
            showMessage(indexReady
                ? "Nhập từ khóa để tìm bài viết, giải đấu và các trang của CLB."
                : "Đang tải dữ liệu tìm kiếm…");
            return;
        }
        if (!indexReady) {
            showMessage("Đang tải dữ liệu tìm kiếm…");
            return;
        }

        // Giữ top-N đã sắp xếp trong lúc quét thay vì sắp xếp toàn bộ kết quả khớp.
        const terms = normalized.split(/\s+/);
        const matches = [];
        for (const item of index) {
            const score = scoreSearchItem(item.normalized, normalized, terms);
            if (score) insertTopMatch(matches, { item, score }, SEARCH_MAX_RESULTS);
        }

        if (!matches.length) {
            showMessage("Không tìm thấy kết quả phù hợp.");
            return;
        }
        setStatus(matches.length + " kết quả phù hợp.");
        const fragment = document.createDocumentFragment();
        matches.forEach(({ item }) => fragment.appendChild(createSearchResultRow(item)));
        results.replaceChildren(fragment);
    }

    function loadIndex() {
        if (indexReady) {
            renderResults(input.value);
            return Promise.resolve(index);
        }
        if (indexPromise) return indexPromise;

        indexPromise = fetch("/search.json", { headers: { Accept: "application/json" } })
            .then((response) => {
                if (!response.ok) throw new Error("HTTP " + response.status);
                return response.json();
            })
            .then((entries) => {
                if (!Array.isArray(entries)) throw new Error("Chỉ mục tìm kiếm không hợp lệ.");
                index = parseSearchIndex(entries);
                indexReady = true;
                renderResults(input.value);
                return index;
            })
            .catch((error) => {
                console.error("Không thể tải chỉ mục tìm kiếm:", error);
                indexPromise = null;
                showMessage("Không thể tải dữ liệu tìm kiếm. Hãy thử lại.");
                return [];
            });
        return indexPromise;
    }

    function openModal() {
        if (mobileNav?.classList.contains("active")) closeMobileNav();
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        modal.classList.add("active");
        modal.setAttribute("aria-hidden", "false");
        input.focus();
        loadIndex();
    }

    function closeModal() {
        window.clearTimeout(searchTimer);
        modal.classList.remove("active");
        modal.setAttribute("aria-hidden", "true");
        document.body.style.overflow = previousOverflow;
        input.value = "";
        results.textContent = "";
        setStatus("");
        trigger.focus();
    }

    trigger.addEventListener("click", openModal);
    closeButton.addEventListener("click", closeModal);
    modal.addEventListener("click", (event) => {
        if (event.target === modal) closeModal();
    });

    input.addEventListener("input", (event) => {
        window.clearTimeout(searchTimer);
        const query = event.target.value;
        searchTimer = window.setTimeout(() => renderResults(query), SEARCH_DEBOUNCE_MS);
    });
    input.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown") return;
        const firstResult = results.querySelector(".search-result-item");
        if (!firstResult) return;
        event.preventDefault();
        firstResult.focus();
    });
    results.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const links = Array.from(results.querySelectorAll(".search-result-item"));
        const current = links.indexOf(document.activeElement);
        const next = event.key === "ArrowDown" ? Math.min(current + 1, links.length - 1) : current - 1;
        event.preventDefault();
        if (next < 0) input.focus();
        else links[next]?.focus();
    });

    modal.addEventListener("keydown", (event) => {
        if (event.key !== "Tab") return;
        const focusable = Array.from(
            modal.querySelectorAll("button:not([disabled]),input:not([disabled]),a[href]"),
        ).filter((element) => element.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    // `event.key` có thể undefined với sự kiện do autofill của trình duyệt tạo ra.
    document.addEventListener("keydown", (event) => {
        const target = event.target;
        const isEditingOutsideSearch = target instanceof HTMLElement &&
            !modal.contains(target) &&
            (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key?.toLowerCase() === "k") {
            if (isEditingOutsideSearch) return;
            event.preventDefault();
            if (modal.classList.contains("active")) closeModal();
            else openModal();
        } else if (event.key === "Escape" && modal.classList.contains("active")) {
            event.preventDefault();
            closeModal();
        }
    });
}

const POINTER_CARD_SELECTOR = [
    ".event-card", ".post-card", ".partner-item",
    ".list-item-people", ".category-card", ".social-card", ".social-card-group", ".social-link-item",
    ".contact-card", ".contact-method", ".contact-donation", ".video-card", ".card-list .card",
    ".about-card", ".tournament-card", ".event-winner-card"
].join(", ");

/* One pointer listener updates all hovered cards in a single animation frame. */
function initializePointerGlow() {
    let frameId = 0;
    let pending = null;

    function flush() {
        frameId = 0;
        const { cards, x, y } = pending;
        const bounds = cards.map((card) => card.getBoundingClientRect());
        cards.forEach((card, position) => {
            card.style.setProperty("--mouse-x", `${x - bounds[position].left}px`);
            card.style.setProperty("--mouse-y", `${y - bounds[position].top}px`);
        });
    }

    document.addEventListener("pointermove", (event) => {
        if (!(event.target instanceof Element)) return;

        const cards = [];
        for (let card = event.target.closest(POINTER_CARD_SELECTOR); card; card = card.parentElement?.closest(POINTER_CARD_SELECTOR)) {
            cards.push(card);
        }
        if (!cards.length) return;

        pending = { cards, x: event.clientX, y: event.clientY };
        if (!frameId) frameId = window.requestAnimationFrame(flush);
    }, { passive: true });
}

function initializeGlobalTooltips() {
    const tooltip = document.createElement("div");
    tooltip.id = "tvlt-global-tooltip";
    tooltip.className = "tvlt-global-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.setAttribute("aria-hidden", "true");
    document.body.appendChild(tooltip);

    const selector = "[data-ui-tooltip]";
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    let activeTrigger = null;
    let showTimer = 0;
    let hideTimer = 0;

    function updateDescription(trigger, add) {
        const tokens = (trigger.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
        const next = add
            ? Array.from(new Set([...tokens, tooltip.id]))
            : tokens.filter(token => token !== tooltip.id);
        if (next.length) trigger.setAttribute("aria-describedby", next.join(" "));
        else trigger.removeAttribute("aria-describedby");
    }

    function hideTooltip() {
        window.clearTimeout(showTimer);
        window.clearTimeout(hideTimer);
        if (activeTrigger) updateDescription(activeTrigger, false);
        activeTrigger = null;
        tooltip.classList.remove("is-visible");
        tooltip.setAttribute("aria-hidden", "true");
    }

    function showTooltip(trigger) {
        const content = trigger?.getAttribute("data-ui-tooltip")?.trim();
        if (!content || !trigger.isConnected) return;
        if (activeTrigger && activeTrigger !== trigger) updateDescription(activeTrigger, false);

        activeTrigger = trigger;
        tooltip.textContent = content;
        tooltip.style.left = "50vw";
        tooltip.style.top = "0px";
        tooltip.setAttribute("aria-hidden", "false");
        tooltip.classList.add("is-visible");
        updateDescription(trigger, true);

        const anchor = trigger.getBoundingClientRect();
        const bounds = tooltip.getBoundingClientRect();
        const margin = 10;
        const halfWidth = bounds.width / 2;
        const left = Math.max(
            margin + halfWidth,
            Math.min(anchor.left + anchor.width / 2, window.innerWidth - margin - halfWidth)
        );
        let top = anchor.top - bounds.height - 9;
        if (top < margin) top = anchor.bottom + 9;
        if (top + bounds.height > window.innerHeight - margin) {
            top = Math.max(margin, anchor.top - bounds.height - 9);
        }

        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
    }

    function enhanceElement(element) {
        if (!(element instanceof Element)) return;

        if (element.matches(".event-icon")) {
            element.removeAttribute("data-ui-tooltip");
            element.removeAttribute("title");
            return;
        }

        const legacyTitle = element.getAttribute("title");
        if (legacyTitle !== null) {
            if (legacyTitle.trim() && !element.hasAttribute("data-ui-tooltip")) {
                element.setAttribute("data-ui-tooltip", legacyTitle.trim());
            }
            element.removeAttribute("title");
        }

        if (
            !element.hasAttribute("data-ui-tooltip") &&
            element.matches("a[aria-label], button[aria-label], [role='button'][aria-label]")
        ) {
            const visibleText = element.textContent?.replace(/\s+/g, " ").trim();
            const accessibleLabel = element.getAttribute("aria-label")?.trim();
            if (!visibleText && accessibleLabel) element.setAttribute("data-ui-tooltip", accessibleLabel);
        }
    }

    function enhanceTree(root) {
        if (root instanceof Element) enhanceElement(root);
        root.querySelectorAll?.("[title], a[aria-label], button[aria-label], [role='button'][aria-label]")
            .forEach(enhanceElement);
    }

    function getTrigger(target) {
        if (!(target instanceof Element)) return null;
        const trigger = target.closest(selector);
        if (!trigger || trigger.matches(".event-icon")) return null;
        return trigger.getAttribute("data-ui-tooltip")?.trim() ? trigger : null;
    }

    enhanceTree(document);

    const observer = new MutationObserver(records => {
        records.forEach(record => {
            if (record.type === "attributes") {
                enhanceElement(record.target);
                return;
            }
            record.addedNodes.forEach(node => {
                if (node instanceof Element) enhanceTree(node);
            });
        });
    });
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["title", "aria-label"],
        childList: true,
        subtree: true
    });

    document.addEventListener("pointerover", event => {
        if (event.pointerType === "touch" || !finePointer.matches) return;
        const trigger = getTrigger(event.target);
        if (!trigger || trigger.contains(event.relatedTarget)) return;
        window.clearTimeout(hideTimer);
        window.clearTimeout(showTimer);
        showTimer = window.setTimeout(() => showTooltip(trigger), 320);
    }, { passive: true });

    document.addEventListener("pointerout", event => {
        const trigger = getTrigger(event.target);
        if (!trigger || trigger.contains(event.relatedTarget)) return;
        window.clearTimeout(showTimer);
        hideTimer = window.setTimeout(hideTooltip, 90);
    }, { passive: true });

    document.addEventListener("focusin", event => {
        const trigger = getTrigger(event.target);
        if (!trigger) return;
        window.clearTimeout(showTimer);
        window.clearTimeout(hideTimer);
        showTooltip(trigger);
    });

    document.addEventListener("focusout", event => {
        const trigger = getTrigger(event.target);
        if (trigger && !trigger.contains(event.relatedTarget)) hideTooltip();
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && activeTrigger) hideTooltip();
    });
    document.addEventListener("scroll", hideTooltip, { capture: true, passive: true });
    window.addEventListener("resize", hideTooltip, { passive: true });
}

function initializeCardEffects() {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!reduceMotion && finePointer) initializePointerGlow();
}

onReady(() => {
    const navigation = initializeNavigation();
    initializeScrollEffects();
    initializeGlobalSearch(navigation);
    initializeCardEffects();
    initializeGlobalTooltips();
});
})();