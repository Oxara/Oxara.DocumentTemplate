/**
 * SEARCH.JS — erişilebilir, çok sayfalı doküman araması
 * Bağımlılık: search.css
 *
 * Mevcut window.SEARCH_CONFIG ve externalItems sözleşmesi korunur.
 * Büyük koleksiyonlar isteğe bağlı indexUrl veya window.DOCUMENT_SEARCH_INDEX
 * üzerinden build-time üretilmiş kayıtlar sağlayabilir.
 */
(function () {
    'use strict';

    var config = window.SEARCH_CONFIG || {};
    var contentSelector = config.contentSelector || '.container';
    var maxResults = config.maxResults || 50;
    var debounceMs = config.debounceMs || 160;
    var sectionTypes = Object.assign({
        'scenario-card': 'Senaryo',
        'endpoint-card': 'Endpoint',
        'table-wrapper': 'Tablo',
        'callout': 'Not'
    }, config.sectionTypes || {});
    var labels = {
        dialogTitle: config.dialogTitle || 'Dokümanlarda ara',
        scopeText: config.scopeText || 'Bu sayfa ve bağlı dokümanlar',
        promptTitle: config.promptTitle || 'Aramaya başlayın',
        promptText: config.promptText || 'Başlık, kavram, komut veya hata kodu yazabilirsiniz.',
        noResultsTitle: config.noResultsTitle || 'Eşleşen sonuç bulunamadı',
        noResultsText: config.noResultsText || 'Yazımı kontrol edin veya daha kısa bir terim deneyin.',
        resultSingular: config.resultSingular || 'sonuç',
        resultPlural: config.resultPlural || 'sonuç'
    };

    var overlay = null;
    var input = null;
    var resultsElement = null;
    var resultStatus = null;
    var searchableContent = [];
    var selectedIndex = -1;
    var debounceTimer = null;
    var returnFocus = null;
    var previousOverflow = '';
    var loadedIndexBase = '';
    var search = window.search || {};

    function escapeHtml(value) {
        var result = String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        return result;
    }

    function normalize(value) {
        var expanded = String(value || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
        var result = expanded.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9çğıöşü._:/#-]+/g, ' ').replace(/[_./:#-]+/g, ' ').replace(/\s+/g, ' ').trim();
        return result;
    }

    function tokens(value) {
        var result = normalize(value).split(' ').filter(function (token) { return token.length > 0; });
        return result;
    }

    function inferSourceTitle() {
        var brand = document.querySelector('.docs-brand, .brand-title, h1');
        var result = config.sourceTitle || config.collectionTitle || (brand ? brand.textContent.trim() : '') || document.title || 'Doküman';
        return result;
    }

    function recordFromItem(item, order) {
        var title = item.title || '';
        var summary = item.summary || item.preview || item.text || '';
        var record = {
            element: item.element || null,
            id: Object.prototype.hasOwnProperty.call(item, 'anchor') ? item.anchor || '' : item.id || '',
            recordId: item.id || '',
            sourceTitle: item.sourceTitle || inferSourceTitle(),
            sourceKind: item.sourceKind || '',
            sectionType: item.sectionType || 'Sayfa',
            title: title,
            summary: summary,
            preview: summary,
            keywords: item.keywords || '',
            searchText: item.searchText || item.text || summary,
            text: [title, summary, item.keywords || '', item.searchText || item.text || ''].join(' '),
            sectionId: item.sectionId || '',
            url: item.url || '',
            order: typeof item.order === 'number' ? item.order : order
        };
        return record;
    }

    function localRecords() {
        var container = document.querySelector(contentSelector);
        if (!container) return [];
        var sourceTitle = inferSourceTitle();
        var sections = container.querySelectorAll('section, .scenario-card, .endpoint-card, .table-wrapper, .callout');
        var seenAnchors = new Set();
        var records = [];
        sections.forEach(function (section, order) {
            var heading = section.querySelector('h2, h3, h4');
            var title = heading ? heading.textContent.trim() : '';
            var parentSection = section.closest('section');
            var sectionId = parentSection ? parentSection.id : '';
            var anchor = section.id || (heading ? heading.id : '') || sectionId;
            if (anchor && seenAnchors.has(anchor)) return;
            if (anchor) seenAnchors.add(anchor);
            var sectionType = 'İçerik';
            Array.from(section.classList).some(function (className) {
                if (!sectionTypes[className]) return false;
                sectionType = sectionTypes[className];
                return true;
            });
            if (sectionType === 'İçerik' && heading) sectionType = heading.tagName === 'H2' ? 'Bölüm' : 'Alt bölüm';
            var text = (section.textContent || '').replace(/\s+/g, ' ').trim();
            records.push(recordFromItem({element: section, id: anchor, title: title, summary: text.slice(0, 320), searchText: text, sectionId: sectionId, sectionType: sectionType, sourceTitle: sourceTitle}, order));
        });
        container.querySelectorAll('h2[id], h3[id], h4[id]').forEach(function (heading, order) {
            var parentSection = heading.closest('section');
            if (parentSection && parentSection.id && seenAnchors.has(parentSection.id)) return;
            if (seenAnchors.has(heading.id)) return;
            seenAnchors.add(heading.id);
            records.push(recordFromItem({element: heading, id: heading.id, title: heading.textContent.trim(), summary: heading.textContent.trim(), sectionId: heading.closest('section')?.id || '', sectionType: heading.tagName === 'H2' ? 'Bölüm' : 'Alt bölüm', sourceTitle: sourceTitle}, sections.length + order));
        });
        return records;
    }

    function currentPath() {
        try { return new URL(window.location.href).pathname.replace(/\/index\.html$/, '/'); }
        catch (_) { return window.location.pathname || ''; }
    }

    function resolveIndexedUrl(url, basePath) {
        if (!url) return '';
        try {
            var base = loadedIndexBase || window.location.href;
            if (basePath) base = new URL(basePath, base).href;
            return new URL(url, base).href;
        } catch (_) { return url; }
    }

    function generatedRecords() {
        var payload = window.DOCUMENT_SEARCH_INDEX;
        if (!payload) return [];
        var items = Array.isArray(payload) ? payload : payload.items || [];
        var basePath = Array.isArray(payload) ? '' : payload.basePath || '';
        var pagePath = currentPath();
        return items.map(function (item, order) {
            var copy = Object.assign({}, item, {url: resolveIndexedUrl(item.url, basePath)});
            return recordFromItem(copy, order);
        }).filter(function (item) {
            if (!item.url) return true;
            try { return new URL(item.url, window.location.href).pathname.replace(/\/index\.html$/, '/') !== pagePath; }
            catch (_) { return true; }
        });
    }

    function rebuildIndex() {
        var allRecords = localRecords();
        var supplied = (config.externalItems || []).map(recordFromItem);
        allRecords.push.apply(allRecords, generatedRecords());
        allRecords.push.apply(allRecords, supplied);
        var unique = new Map();
        allRecords.forEach(function (item) {
            var route = item.url;
            try { route = item.url ? new URL(item.url, window.location.href).pathname : ''; } catch (_) {}
            var key = [route, item.id || item.sectionId, normalize(item.title)].join('|');
            if (!unique.has(key)) unique.set(key, item);
        });
        searchableContent = Array.from(unique.values());
        return searchableContent;
    }

    function fieldScore(field, query, queryTokens, weights) {
        var value = normalize(field);
        if (!value) return 0;
        var score = 0;
        if (value === query) score += weights.exact;
        else if (value.startsWith(query)) score += weights.prefix;
        else if (value.includes(query)) score += weights.phrase;
        var words = value.split(' ');
        var matches = queryTokens.filter(function (token) { return words.some(function (word) { return word === token || word.startsWith(token); }); }).length;
        score += matches * weights.token;
        if (queryTokens.length > 1 && matches === queryTokens.length) score += weights.coverage;
        return score;
    }

    function rankRecords(records, query) {
        var normalizedQuery = normalize(query);
        if (normalizedQuery.length < 2) return [];
        var queryTokens = tokens(query);
        var ranked = records.map(function (item) {
            var score = 0;
            score += fieldScore(item.title, normalizedQuery, queryTokens, {exact: 1200, prefix: 700, phrase: 420, token: 110, coverage: 180});
            score += fieldScore(item.keywords, normalizedQuery, queryTokens, {exact: 600, prefix: 340, phrase: 220, token: 70, coverage: 100});
            score += fieldScore(item.sourceTitle, normalizedQuery, queryTokens, {exact: 260, prefix: 160, phrase: 100, token: 35, coverage: 50});
            score += fieldScore(item.sectionType, normalizedQuery, queryTokens, {exact: 180, prefix: 100, phrase: 70, token: 25, coverage: 30});
            score += fieldScore(item.searchText || item.text, normalizedQuery, queryTokens, {exact: 100, prefix: 70, phrase: 50, token: 12, coverage: 25});
            return Object.assign({}, item, {score: score});
        }).filter(function (item) { return item.score > 0; });
        ranked.sort(function (left, right) { return right.score - left.score || left.order - right.order || left.title.localeCompare(right.title, 'tr'); });
        return ranked;
    }

    function highlight(value, term) {
        var safeValue = escapeHtml(value);
        if (!term || term.length < 2) return safeValue;
        var safeTerm = escapeHtml(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        var result = safeValue.replace(new RegExp('(' + safeTerm + ')', 'gi'), '<mark>$1</mark>');
        return result;
    }

    function snippet(item, term) {
        var source = item.searchText || item.text || item.summary || '';
        var position = normalize(source).indexOf(normalize(term));
        if (position < 0) return item.summary || source.slice(0, 180);
        var start = Math.max(0, position - 55);
        var end = Math.min(source.length, position + term.length + 100);
        var result = (start ? '…' : '') + source.slice(start, end).trim() + (end < source.length ? '…' : '');
        return result;
    }

    function emptyState(noResults) {
        var title = noResults ? labels.noResultsTitle : labels.promptTitle;
        var text = noResults ? labels.noResultsText : labels.promptText;
        resultsElement.innerHTML = '<div class="search-empty-state"><span class="search-empty-icon" aria-hidden="true">⌕</span><strong>' + escapeHtml(title) + '</strong><p>' + escapeHtml(text) + '</p></div>';
        if (resultStatus) resultStatus.textContent = noResults ? '0 ' + labels.resultPlural : '';
    }

    function resultTarget(result) {
        var anchor = result.id || result.sectionId || '';
        var suffix = anchor ? '#' + encodeURIComponent(anchor) : '';
        var url = result.url || '';
        if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^(?:https?|file):/i.test(url)) url = '';
        var target = url + suffix;
        return target || suffix || '#';
    }

    function renderResults(results, query) {
        if (!resultsElement) return;
        var focused = document.activeElement;
        var focusKey = resultsElement.contains && resultsElement.contains(focused) && focused.dataset ? focused.dataset.searchKey : null;
        if (typeof focusKey !== 'string') focusKey = null;
        if (!query || query.trim().length < 2) {
            emptyState(false);
            selectedIndex = -1;
            restoreResultFocus(focusKey);
            return;
        }
        if (!results.length) {
            emptyState(true);
            selectedIndex = -1;
            restoreResultFocus(focusKey);
            return;
        }
        if (resultStatus) resultStatus.textContent = results.length + ' ' + (results.length === 1 ? labels.resultSingular : labels.resultPlural);
        resultsElement.innerHTML = results.map(function (result, index) {
            var meta = [result.sourceTitle, result.sectionType].filter(Boolean).map(function (value) { return '<span>' + escapeHtml(value) + '</span>'; }).join('<span class="search-result-separator" aria-hidden="true">/</span>');
            var key = JSON.stringify([result.url || '', result.id || result.sectionId || '', result.title || '']);
            return '<a class="search-result-item" href="' + escapeHtml(resultTarget(result)) + '" data-search-result="' + index + '" data-search-key="' + escapeHtml(key) + '">' +
                '<div class="search-result-meta">' + meta + '</div>' +
                '<div class="search-result-heading"><strong class="search-result-title">' + highlight(result.title || '(Başlıksız)', query) + '</strong><span class="search-result-arrow" aria-hidden="true">→</span></div>' +
                '<div class="search-result-content">' + highlight(snippet(result, query), query) + '</div></a>';
        }).join('');
        resultsElement.querySelectorAll('[data-search-result]').forEach(function (link) {
            link.addEventListener('focus', function () { selectResult(Number(link.dataset.searchResult), false); });
            link.addEventListener('click', function (event) {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
                var result = results[Number(link.dataset.searchResult)];
                if (result.url) return;
                event.preventDefault();
                navigateToResult(result.id || '', result.sectionId, '');
            });
        });
        selectedIndex = -1;
        restoreResultFocus(focusKey);
    }

    function restoreResultFocus(key) {
        if (key === null) return;
        var links = Array.from(resultsElement.querySelectorAll('[data-search-result]'));
        var index = links.findIndex(function (link) { return link.dataset.searchKey === key; });
        if (index >= 0) selectResult(index, true);
        else if (input) input.focus();
    }

    function performSearch(query) {
        var ranked = rankRecords(searchableContent, query).slice(0, maxResults);
        renderResults(ranked, query);
        return ranked;
    }

    function selectResult(index, focus) {
        var links = Array.from(document.querySelectorAll('.search-result-item'));
        if (!links.length) return;
        var next = Math.max(0, Math.min(index, links.length - 1));
        links.forEach(function (link) { link.classList.remove('selected'); });
        selectedIndex = next;
        links[next].classList.add('selected');
        if (focus) {
            links[next].focus();
            links[next].scrollIntoView({block: 'nearest'});
        }
    }

    function navigateToResult(anchor, sectionId, url) {
        if (url) {
            closeSearch();
            window.location.href = url + (anchor ? '#' + encodeURIComponent(anchor) : '');
            return;
        }
        var target = (anchor && document.getElementById(anchor)) || (sectionId && document.getElementById(sectionId));
        closeSearch();
        if (!target) return;
        setTimeout(function () {
            target.scrollIntoView({behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
            target.classList.add('search-target-highlight');
            setTimeout(function () { target.classList.remove('search-target-highlight'); }, 1500);
        }, 100);
    }

    function handleKeyboard(event) {
        if (!overlay || !overlay.classList.contains('active')) return;
        var links = Array.from(document.querySelectorAll('.search-result-item'));
        if (event.key === 'Tab') {
            var modal = overlay.querySelector('.search-modal');
            var controls = modal ? Array.from(modal.querySelectorAll('input, button:not([disabled]), a[href]')).filter(function (item) { return !item.hidden; }) : [];
            var first = controls[0], last = controls[controls.length - 1];
            if (first && (!modal.contains(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last))) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
            return;
        }
        var narrow = window.matchMedia('(max-width: 759px)').matches;
        var columns = narrow ? 1 : 2;
        var delta = 0;
        if (event.key === 'ArrowDown') delta = columns;
        if (event.key === 'ArrowUp') delta = -columns;
        if (event.target !== input && !narrow && event.key === 'ArrowRight') delta = 1;
        if (event.target !== input && !narrow && event.key === 'ArrowLeft') delta = -1;
        if (delta) {
            event.preventDefault();
            selectResult((selectedIndex < 0 ? (delta > 0 ? -delta : 0) : selectedIndex) + delta, true);
            return;
        }
        if (event.key === 'Enter' && event.target === input && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            if (links[selectedIndex] || links[0]) (links[selectedIndex] || links[0]).click();
        }
        if (event.key === 'Escape') closeSearch();
    }

    function openSearch() {
        if (!overlay) return;
        if (!overlay.classList.contains('active')) {
            returnFocus = document.activeElement;
            previousOverflow = document.body.style.overflow;
        }
        overlay.classList.add('active');
        overlay.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        if (input) { input.focus(); input.select(); }
        document.addEventListener('keydown', handleKeyboard);
    }

    function closeSearch() {
        if (!overlay || !overlay.classList.contains('active')) return;
        overlay.classList.remove('active');
        overlay.setAttribute('aria-hidden', 'true');
        document.body.style.overflow = previousOverflow;
        if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
        if (input) input.value = '';
        renderResults([], '');
        document.removeEventListener('keydown', handleKeyboard);
        if (returnFocus && returnFocus.isConnected) returnFocus.focus();
    }

    function closeSearchOnOverlay(event) {
        if (event.target === overlay) closeSearch();
    }

    function automaticIndexUrl() {
        if (config.indexUrl) return config.indexUrl;
        var pathname = window.location.pathname || '';
        if (!/\/handbook\/[^/]+\//.test(pathname)) return '';
        var result = /\/handbook\/[^/]+\/docs\//.test(pathname) ? '../search-index.js' : 'search-index.js';
        return result;
    }

    function loadGeneratedIndex() {
        if (window.DOCUMENT_SEARCH_INDEX) return Promise.resolve(rebuildIndex());
        var indexUrl = automaticIndexUrl();
        if (!indexUrl || typeof document.createElement !== 'function') return Promise.resolve(searchableContent);
        return new Promise(function (resolve) {
            var script = document.createElement('script');
            script.src = indexUrl;
            script.async = true;
            script.onload = function () {
                try { loadedIndexBase = new URL(script.src, window.location.href).href; } catch (_) { loadedIndexBase = script.src; }
                rebuildIndex();
                if (input && input.value.trim().length >= 2) performSearch(input.value);
                resolve(searchableContent);
            };
            script.onerror = function () { resolve(searchableContent); };
            (document.head || document.documentElement).appendChild(script);
        });
    }

    function enhanceModal(modal) {
        if (!modal || typeof modal.querySelector !== 'function' || typeof modal.insertAdjacentHTML !== 'function') return;
        if (!modal.querySelector('.search-modal-header')) modal.insertAdjacentHTML('afterbegin', '<div class="search-modal-header"><div><span class="search-modal-eyebrow">Arama</span><h2 id="searchDialogTitle">' + escapeHtml(labels.dialogTitle) + '</h2><p>' + escapeHtml(labels.scopeText) + '</p></div></div>');
        if (!modal.querySelector('.search-results-status')) {
            var wrapper = modal.querySelector('.search-input-wrapper');
            if (wrapper) wrapper.insertAdjacentHTML('afterend', '<div class="search-results-status" id="searchResultsStatus" role="status" aria-live="polite"></div>');
        }
        if (!modal.querySelector('.search-modal-footer')) modal.insertAdjacentHTML('beforeend', '<div class="search-modal-footer" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> satır</span><span><kbd>←</kbd><kbd>→</kbd> kart</span><span><kbd>Enter</kbd> aç</span><span><kbd>Esc</kbd> kapat</span></div>');
    }

    function init() {
        overlay = document.getElementById('searchOverlay');
        input = document.getElementById('searchInput');
        resultsElement = document.getElementById('searchResults');
        if (!overlay) return;
        var modal = overlay.querySelector('.search-modal');
        enhanceModal(modal);
        resultStatus = document.getElementById('searchResultsStatus');
        overlay.setAttribute('aria-hidden', 'true');
        if (modal) {
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            if (modal.querySelector && modal.querySelector('#searchDialogTitle')) modal.setAttribute('aria-labelledby', 'searchDialogTitle');
            else modal.setAttribute('aria-label', labels.dialogTitle);
        }
        if (input && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', 'Arama metni');
        var closeButton = modal && modal.querySelector ? modal.querySelector('.search-close') : null;
        if (closeButton && !closeButton.hasAttribute('aria-label')) closeButton.setAttribute('aria-label', 'Aramayı kapat');
        if (resultsElement && !resultsElement.hasAttribute('aria-label')) resultsElement.setAttribute('aria-label', 'Arama sonuçları');
        rebuildIndex();
        renderResults([], '');
        search.indexReady = loadGeneratedIndex();
        if (input) input.addEventListener('input', function (event) {
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(function () { performSearch(event.target.value); }, debounceMs);
        });
        document.addEventListener('keydown', function (event) {
            if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase('tr-TR') === 'k') {
                event.preventDefault();
                openSearch();
            }
            if (event.key === 'Escape' && overlay.classList.contains('active')) closeSearch();
        });
    }

    search.openSearch = openSearch;
    search.closeSearch = closeSearch;
    search.closeSearchOnOverlay = closeSearchOnOverlay;
    search.navigateToResult = navigateToResult;
    search.performSearch = performSearch;
    search.rankRecords = rankRecords;
    search.refreshIndex = rebuildIndex;
    search.indexReady = Promise.resolve([]);
    window.search = search;

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
}());
