/* Reading utilities for article pages. */
(() => {
"use strict";

const WORDS_PER_MINUTE = 200;
const COPY_FEEDBACK_MS = 1600;

/* Use execCommand only when Clipboard API is unavailable. */
async function copyTextToClipboard(value) {
    const text = String(value ?? "");
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
    }
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    if (!copied) throw new Error("Trình duyệt không hỗ trợ sao chép.");
}

function bindCopyButton(button, getText, { errorLabel }) {
    const originalLabel = button.textContent.trim();
    let resetTimer = 0;

    const flash = (label, copied) => {
        window.clearTimeout(resetTimer);
        button.textContent = label;
        button.classList.toggle("is-copied", copied);
        resetTimer = window.setTimeout(() => {
            button.textContent = originalLabel;
            button.classList.remove("is-copied");
        }, COPY_FEEDBACK_MS);
    };

    button.addEventListener("click", async () => {
        try {
            await copyTextToClipboard(getText());
            flash("Đã sao chép", true);
        } catch (error) {
            console.error(error);
            flash(errorLabel, false);
        }
    });
}

function showReadingTime(article) {
    const wordCount = (article.textContent || "").trim().split(/\s+/).filter(Boolean).length;
    const badge = document.querySelector(".reading-time");
    if (badge) badge.textContent = `${Math.max(1, Math.ceil(wordCount / WORDS_PER_MINUTE))} phút đọc`;
}

function buildTableOfContents(article) {
    const headings = Array.from(article.querySelectorAll("h2,h3"));
    if (headings.length < 2 || article.querySelector("#post-toc")) return;

    const toc = document.createElement("nav");
    toc.id = "post-toc";
    toc.className = "post-toc";
    toc.setAttribute("aria-label", "Mục lục bài viết");
    const label = document.createElement("strong");
    label.textContent = "Mục lục";
    const list = document.createElement("ol");
    const usedIds = new Set();

    headings.forEach((heading, headingIndex) => {
        let base = heading.id ||
            window.removeVietnameseTones(heading.textContent).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        if (!base) base = "muc-" + (headingIndex + 1);

        let id = base;
        let suffix = 2;
        while (usedIds.has(id) || (document.getElementById(id) && document.getElementById(id) !== heading)) id = base + "-" + suffix++;
        usedIds.add(id);
        heading.id = id;

        const item = document.createElement("li");
        if (heading.tagName === "H3") item.classList.add("post-toc__subitem");
        const link = document.createElement("a");
        link.href = "#" + id;
        link.textContent = heading.textContent.trim();
        item.appendChild(link);
        list.appendChild(item);
    });

    toc.append(label, list);
    article.insertBefore(toc, article.firstChild);
}

function addCopyButtons(article) {
    const copyPage = document.getElementById("copy-page-link");
    if (copyPage && copyPage.dataset.initialized !== "true") {
        copyPage.dataset.initialized = "true";
        bindCopyButton(copyPage, () => window.location.href, { errorLabel: "Không sao chép được" });
    }

    article.querySelectorAll("pre").forEach((pre) => {
        if (pre.querySelector(".copy-code-btn")) return;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "copy-code-btn";
        button.textContent = "Sao chép mã";
        bindCopyButton(button, () => pre.querySelector("code")?.textContent || pre.textContent, { errorLabel: "Lỗi sao chép" });
        pre.appendChild(button);
    });

    article.querySelectorAll(".tournament-code,[data-tournament-code]").forEach((element) => {
        if (element.dataset.copyButtonAdded === "true") return;
        element.dataset.copyButtonAdded = "true";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "copy-code-btn copy-code-btn--inline";
        button.textContent = "Sao chép mã";
        bindCopyButton(button, () => element.dataset.tournamentCode || element.textContent.trim(), { errorLabel: "Lỗi sao chép" });
        element.insertAdjacentElement("afterend", button);
    });
}

function initializeReadingUtilities() {
    const article = document.querySelector(".post-contents");
    if (!article) return;
    showReadingTime(article);
    buildTableOfContents(article);
    addCopyButtons(article);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initializeReadingUtilities, { once: true });
else initializeReadingUtilities();
})();
