import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const appHtml = readFileSync(join(repoRoot, 'RecycleRadar.html'), 'utf8');
const pptHtml = readFileSync(join(repoRoot, 'RecycleRadar-PPT.html'), 'utf8');

function extractScripts(html) {
    return [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
}

function createFakeElement(tagName = 'div') {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    let rawText = '';

    const el = {
        tagName: tagName.toUpperCase(),
        dataset: {},
        style: {},
        hidden: false,
        value: '',
        checked: false,
        isConnected: true,
        scrollTop: 0,
        focused: false,
        scrolled: false,
        get firstChild() {
            return children[0] || null;
        },
        get children() {
            return children;
        },
        get textContent() {
            if (children.length === 0) return rawText;
            return rawText + children.map(c => c.textContent).join('');
        },
        set textContent(val) {
            children.length = 0;
            rawText = String(val ?? '');
        },
        get className() {
            return [...classes].join(' ');
        },
        set className(val) {
            classes.clear();
            for (const part of String(val || '').split(/\s+/).filter(Boolean)) {
                classes.add(part);
            }
        },
        classList: {
            add(...names) {
                names.forEach(n => classes.add(n));
            },
            remove(...names) {
                names.forEach(n => classes.delete(n));
            },
            contains(name) {
                return classes.has(name);
            },
            toggle(name, force) {
                if (force === undefined) {
                    if (classes.has(name)) {
                        classes.delete(name);
                        return false;
                    }
                    classes.add(name);
                    return true;
                }
                if (force) classes.add(name);
                else classes.delete(name);
                return Boolean(force);
            },
        },
        setAttribute(name, value) {
            const strVal = String(value);
            attrs.set(name, strVal);
            if (name === 'id') el.id = strVal;
            if (name === 'class') el.className = strVal;
            if (name.startsWith('data-')) {
                const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                el.dataset[key] = strVal;
            }
        },
        getAttribute(name) {
            return attrs.has(name) ? attrs.get(name) : null;
        },
        removeAttribute(name) {
            attrs.delete(name);
        },
        appendChild(node) {
            children.push(node);
            return node;
        },
        append(...nodes) {
            nodes.forEach(n => el.appendChild(n));
        },
        insertBefore(node, refNode) {
            const idx = children.indexOf(refNode);
            if (idx === -1) children.push(node);
            else children.splice(idx, 0, node);
            return node;
        },
        replaceChildren(...nodes) {
            rawText = '';
            children.length = 0;
            for (const node of nodes) {
                if (node && node.tagName === '#FRAGMENT') {
                    children.push(...node.children);
                } else {
                    children.push(node);
                }
            }
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        dispatch(type, event = {}) {
            const evt = {
                type,
                target: el,
                defaultPrevented: false,
                preventDefault() {
                    this.defaultPrevented = true;
                },
                ...event,
            };
            for (const fn of listeners.get(type) || []) fn(evt);
            return evt;
        },
        focus() {
            el.focused = true;
        },
        scrollIntoView() {
            el.scrolled = true;
        },
        querySelector(selector) {
            return el.querySelectorAll(selector)[0] || null;
        },
        querySelectorAll(selector) {
            const matches = [];
            const visit = (node) => {
                if (!node || !node.children) return;
                for (const child of node.children) {
                    if (matchesSimpleSelector(child, selector)) matches.push(child);
                    visit(child);
                }
            };
            visit(el);
            return matches;
        },
    };
    return el;
}

function matchesSimpleSelector(el, selector) {
    if (!el || !el.classList) return false;
    if (selector === '.location-status') return el.classList.contains('location-status');
    if (selector === '.result-card') return el.classList.contains('result-card');
    if (selector === '.controls') return el.classList.contains('controls');
    if (selector === '.slide') return el.classList.contains('slide');
    const cardDataMatch = selector.match(/^\.result-card\[data-center-id="([^"]+)"\]$/);
    if (cardDataMatch) {
        return el.classList.contains('result-card') && el.dataset.centerId === cardDataMatch[1];
    }
    return false;
}

function createRecycleRadarHarness() {
    const elements = new Map();
    const register = (id, tag = 'div', className = '') => {
        const el = createFakeElement(tag);
        el.id = id;
        if (className) el.className = className;
        elements.set(id, el);
        return el;
    };

    const controls = register('controls', 'aside', 'controls');
    const filterForm = register('filterForm', 'form');
    const search = register('search', 'input');
    const radius = register('radius', 'input');
    radius.value = '5';
    const radiusError = register('radiusError', 'span', 'field-error');
    radiusError.hidden = true;
    const material = register('material', 'select');
    const resultCount = register('resultCount', 'h2');
    const results = register('results', 'div');
    const infoPanel = register('infoPanel', 'section', 'info-panel');
    infoPanel.hidden = true;
    const panelTitle = register('panelTitle', 'h2');
    const panelContent = register('panelContent', 'div');
    const closePanelBtn = register('closePanelBtn', 'button');

    const amenityCheckboxes = ['24/7', 'free', 'parking', 'disabled'].map((value, idx) => {
        const cb = register(`amen-${idx}`, 'input');
        cb.type = 'checkbox';
        cb.value = value;
        cb.checked = false;
        return cb;
    });

    const docListeners = new Map();
    const document = {
        getElementById: (id) => elements.get(id) || null,
        createElement: (tag) => createFakeElement(tag),
        createTextNode: (text) => ({ tagName: '#TEXT', textContent: String(text), children: [] }),
        createDocumentFragment: () => createFakeElement('#FRAGMENT'),
        querySelector(selector) {
            if (selector === '.controls') return controls;
            const match = selector.match(/^\.result-card\[data-center-id="([^"]+)"\]$/);
            if (match) return results.querySelector(selector);
            return null;
        },
        querySelectorAll(selector) {
            if (selector === '.checkbox-group input[type="checkbox"]:checked') {
                return amenityCheckboxes.filter(cb => cb.checked);
            }
            if (selector === '.result-card') {
                return results.querySelectorAll('.result-card');
            }
            return [];
        },
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        fire(type) {
            for (const fn of docListeners.get(type) || []) fn({ type });
        },
    };

    const context = {
        document,
        window: { matchMedia: () => ({ matches: true }) },
        console: { log() {} },
    };
    vm.createContext(context);
    const [script] = extractScripts(appHtml);
    vm.runInContext(script, context, { filename: 'RecycleRadar.html' });
    document.fire('DOMContentLoaded');

    return {
        context,
        controls,
        filterForm,
        search,
        radius,
        radiusError,
        material,
        resultCount,
        results,
        infoPanel,
        panelTitle,
        panelContent,
        closePanelBtn,
        amenityCheckboxes,
    };
}

function createPptHarness() {
    const slides = Array.from({ length: 14 }, () => {
        const s = createFakeElement('section');
        s.className = 'slide';
        return s;
    });
    slides[0].classList.add('active');

    const currentSlide = createFakeElement('span');
    currentSlide.id = 'currentSlide';
    const totalSlides = createFakeElement('span');
    totalSlides.id = 'totalSlides';
    const prevBtn = createFakeElement('button');
    prevBtn.id = 'prevBtn';
    const nextBtn = createFakeElement('button');
    nextBtn.id = 'nextBtn';

    const byId = new Map([
        ['currentSlide', currentSlide],
        ['totalSlides', totalSlides],
        ['prevBtn', prevBtn],
        ['nextBtn', nextBtn],
    ]);

    const docListeners = new Map();
    const document = {
        getElementById: (id) => byId.get(id) || null,
        querySelectorAll: (selector) => (selector === '.slide' ? slides : []),
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        dispatchKey(key, extra = {}) {
            const evt = {
                key,
                altKey: false,
                ctrlKey: false,
                metaKey: false,
                shiftKey: false,
                defaultPrevented: false,
                target: { tagName: 'BODY', isContentEditable: false },
                preventDefault() {
                    this.defaultPrevented = true;
                },
                ...extra,
            };
            for (const fn of docListeners.get('keydown') || []) fn(evt);
            return evt;
        },
    };

    const context = { document, console: { log() {} } };
    vm.createContext(context);
    const [script] = extractScripts(pptHtml);
    vm.runInContext(script, context, { filename: 'RecycleRadar-PPT.html' });

    return { context, slides, currentSlide, totalSlides, prevBtn, nextBtn, document };
}

test('inline scripts parse cleanly and avoid innerHTML sinks', () => {
    for (const [file, html] of [['RecycleRadar.html', appHtml], ['RecycleRadar-PPT.html', pptHtml]]) {
        const scripts = extractScripts(html);
        assert.equal(scripts.length, 1, `${file} should have exactly one inline script`);
        new vm.Script(scripts[0], { filename: file });
        assert.equal(/\binnerHTML\b/.test(scripts[0]), false, `${file} should not assign innerHTML`);
    }
});

test('HTML markup integrity and accessibility invariants', () => {
    for (const [file, html] of [['RecycleRadar.html', appHtml], ['RecycleRadar-PPT.html', pptHtml]]) {
        assert.match(html, /^<!DOCTYPE html>/i, `${file} must declare HTML5 doctype`);
        assert.match(html, /<html lang="en">/i, `${file} must declare lang="en"`);
        assert.match(html, /<main\b/i, `${file} must include a <main> landmark`);
        assert.equal(/<script[^>]*>[\s\S]*?<\/script>/i.test(html), true);

        const withoutScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
        const ids = [...withoutScripts.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
        assert.equal(ids.length, new Set(ids).size, `${file} must have unique IDs`);

        const fors = [...withoutScripts.matchAll(/\bfor="([^"]+)"/g)].map(m => m[1]);
        for (const target of fors) {
            assert.equal(ids.includes(target), true, `${file} label for="${target}" must match an existing id`);
        }

        const blankLinks = [...withoutScripts.matchAll(/<a\b[^>]*target="_blank"[^>]*>/gi)];
        for (const [tag] of blankLinks) {
            assert.match(tag, /rel="[^"]*noopener[^"]*noreferrer[^"]*"/i, `${file} external link missing noopener noreferrer`);
        }
    }

    assert.match(appHtml, /<fieldset\b[\s\S]*?<legend>Amenities<\/legend>/i);
    assert.match(appHtml, /id="resultCount"[^>]*aria-live="polite"/i);
    assert.equal(/onclick=/i.test(appHtml), false);
    assert.equal(/onclick=/i.test(pptHtml), false);
});

test('RecycleRadar-PPT links to RecycleRadar.html without dead placeholders', () => {
    assert.equal(
        /recycleradar\.local/i.test(pptHtml),
        false,
        'RecycleRadar-PPT.html must not contain the dead recycleradar.local placeholder'
    );
    assert.match(
        pptHtml,
        /<a\b[^>]*href="RecycleRadar\.html"[^>]*>RecycleRadar\.html<\/a>/,
        'RecycleRadar-PPT.html must link to RecycleRadar.html'
    );
    assert.equal(
        existsSync(join(repoRoot, 'RecycleRadar.html')),
        true,
        'Linked RecycleRadar.html target must exist'
    );
});

test('RecycleRadar displayLocationStatus inserts once safely', () => {
    const h = createRecycleRadarHarness();
    assert.equal(h.controls.querySelectorAll('.location-status').length, 1);
    h.context.displayLocationStatus();
    assert.equal(h.controls.querySelectorAll('.location-status').length, 1);
});

test('RecycleRadar filters by amenities, trimmed case-insensitive name, material, and fractional radius', () => {
    const h = createRecycleRadarHarness();

    // Default radius 5 returns 2 centers (2.3 km, 4.1 km)
    h.filterForm.dispatch('submit');
    assert.equal(h.results.children.length, 2);
    assert.equal(h.results.children[0].tagName, 'BUTTON');

    // Fractional radius 2.5 must include 2.3 km (previously truncated to 2 by parseInt)
    h.radius.value = '2.5';
    h.context.searchRecyclingCenters();
    assert.equal(h.results.children.length, 1);
    assert.match(h.results.children[0].textContent, /Green Earth Recycling Hub/);

    // Blank radius matches all 4 centers instead of returning 0 via NaN
    h.radius.value = '';
    h.context.searchRecyclingCenters();
    assert.equal(h.results.children.length, 4);

    // Trimmed, case-insensitive name search
    h.search.value = '  TECH  ';
    h.context.searchRecyclingCenters();
    assert.equal(h.results.children.length, 1);
    assert.match(h.results.children[0].textContent, /Tech Recycling Specialists/);
    h.search.value = '';

    // Amenity checkbox filtering (24/7 only -> EcoWaste Solutions)
    h.amenityCheckboxes[0].checked = true;
    h.context.searchRecyclingCenters();
    assert.equal(h.results.children.length, 1);
    assert.match(h.results.children[0].textContent, /EcoWaste Solutions/);

    // Multiple amenities AND-ed together (parking + disabled -> Tech Recycling Specialists)
    h.amenityCheckboxes[0].checked = false;
    h.amenityCheckboxes[2].checked = true;
    h.amenityCheckboxes[3].checked = true;
    h.context.searchRecyclingCenters();
    assert.equal(h.results.children.length, 1);
    assert.match(h.results.children[0].textContent, /Tech Recycling Specialists/);

    // Material + amenity combination yielding zero results
    h.material.value = 'organic';
    h.context.searchRecyclingCenters();
    assert.equal(h.results.children.length, 0);
    assert.match(h.resultCount.textContent, /No recycling centers found/);
});

test('RecycleRadar restores focus to the selected card after the results are rebuilt', () => {
    for (const closeWithEscape of [true, false]) {
        const h = createRecycleRadarHarness();
        h.context.searchRecyclingCenters();
        const original = h.results.children[1];
        original.dispatch('click');
        h.radius.value = '50';
        h.filterForm.dispatch('submit');
        original.isConnected = false;
        const replacement = h.results.children.find(
            card => card.dataset.centerId === original.dataset.centerId
        );
        assert.notEqual(replacement, original);
        assert.equal(replacement.getAttribute('aria-pressed'), 'true');
        if (closeWithEscape) h.infoPanel.dispatch('keydown', { key: 'Escape' });
        else h.closePanelBtn.dispatch('click');
        assert.equal(h.infoPanel.hidden, true);
        assert.equal(replacement.focused, true);
        assert.equal(original.focused, false);
        assert.equal(replacement.getAttribute('aria-pressed'), 'false');
    }
});

test('RecycleRadar validates invalid radius and clears stale details panel', () => {
    const h = createRecycleRadarHarness();
    h.context.searchRecyclingCenters();
    h.results.children[0].dispatch('click');
    assert.equal(h.infoPanel.hidden, false);
    assert.equal(h.infoPanel.classList.contains('active'), true);
    assert.equal(h.panelTitle.textContent, 'Green Earth Recycling Hub');
    assert.equal(h.panelTitle.focused, true);

    // Invalid radius hides panel, clears results, and sets aria-invalid
    h.radius.value = '0';
    h.context.searchRecyclingCenters();
    assert.equal(h.radius.getAttribute('aria-invalid'), 'true');
    assert.equal(h.radiusError.hidden, false);
    assert.equal(h.results.children.length, 0);
    assert.equal(h.infoPanel.hidden, true);
    assert.equal(h.resultCount.classList.contains('is-error'), true);

    // Filtering out the currently selected center hides the stale panel
    h.radius.value = '5';
    h.context.searchRecyclingCenters();
    assert.equal(h.radius.getAttribute('aria-invalid'), null);
    assert.equal(h.radiusError.hidden, true);
    h.context.showCenterDetails(1, h.results.children[0]);
    assert.equal(h.infoPanel.hidden, false);
    h.amenityCheckboxes[0].checked = true; // only id=2 has 24/7
    h.context.searchRecyclingCenters();
    assert.equal(h.infoPanel.hidden, true);

    // Reopen and verify Escape key closes panel and restores focus to trigger card
    const triggerCard = h.results.children[0];
    triggerCard.focused = false;
    triggerCard.dispatch('click');
    assert.equal(h.infoPanel.hidden, false);
    h.infoPanel.dispatch('keydown', { key: 'Escape' });
    assert.equal(h.infoPanel.hidden, true);
    assert.equal(triggerCard.focused, true);

    // Close button closes panel and restores focus
    triggerCard.focused = false;
    triggerCard.dispatch('click');
    assert.equal(h.infoPanel.hidden, false);
    h.closePanelBtn.dispatch('click');
    assert.equal(h.infoPanel.hidden, true);
    assert.equal(triggerCard.focused, true);
});

test('RecycleRadar safely handles untrusted text and out-of-range ratings', () => {
    const h = createRecycleRadarHarness();
    const xssName = '<img src=x onerror=alert(1)>';
    h.context.displayResults([
        {
            id: 99,
            name: xssName,
            address: '1 Test St',
            distance: 1,
            phone: '555-0000',
            hours: 'Always',
            materials: [],
            amenities: [],
            rating: -3,
        },
    ]);
    assert.equal(h.results.children[0].children[0].textContent, xssName);

    // Direct showCenterDetails handles empty arrays and negative ratings without throwing
    vm.runInContext(`recyclingCenters.push({
        id: 99,
        name: ${JSON.stringify(xssName)},
        address: '1 Test St',
        distance: 1,
        phone: '555-0000',
        hours: 'Always',
        materials: [],
        amenities: [],
        rating: -3
    });`, h.context);
    h.context.showCenterDetails(99);
    assert.equal(h.panelTitle.textContent, xssName);
    assert.match(h.panelContent.textContent, /None listed/);
    assert.equal(h.panelContent.textContent.includes('★'), false);
    assert.equal(h.panelContent.textContent.includes('☆☆☆☆☆'), true);
});

test('RecycleRadar-PPT initializes, clamps indices, and updates aria-disabled', () => {
    const p = createPptHarness();
    assert.equal(p.totalSlides.textContent, '14');
    assert.equal(p.currentSlide.textContent, '1');
    assert.equal(p.prevBtn.getAttribute('aria-disabled'), 'true');
    assert.equal(p.nextBtn.getAttribute('aria-disabled'), 'false');

    // Out-of-bounds calls clamp cleanly and keep currentSlide in sync
    p.context.showSlide(999);
    assert.equal(p.currentSlide.textContent, '14');
    assert.equal(p.slides[13].classList.contains('active'), true);
    assert.equal(p.nextBtn.getAttribute('aria-disabled'), 'true');

    p.context.previousSlide();
    assert.equal(p.currentSlide.textContent, '13');
    assert.equal(p.nextBtn.getAttribute('aria-disabled'), 'false');

    p.context.showSlide(-5);
    assert.equal(p.currentSlide.textContent, '1');
    assert.equal(p.prevBtn.getAttribute('aria-disabled'), 'true');
});

test('RecycleRadar-PPT keyboard navigation handles deck keys and ignores modifiers/inputs', () => {
    const p = createPptHarness();

    assert.equal(p.document.dispatchKey('ArrowRight').defaultPrevented, true);
    assert.equal(p.currentSlide.textContent, '2');

    assert.equal(p.document.dispatchKey('PageDown').defaultPrevented, true);
    assert.equal(p.currentSlide.textContent, '3');

    assert.equal(p.document.dispatchKey(' ').defaultPrevented, true);
    assert.equal(p.currentSlide.textContent, '4');

    // Space on a button or link must not hijack native activation
    assert.equal(p.document.dispatchKey(' ', { target: { tagName: 'BUTTON' } }).defaultPrevented, false);
    assert.equal(p.document.dispatchKey(' ', { target: { tagName: 'A' } }).defaultPrevented, false);
    assert.equal(p.currentSlide.textContent, '4');

    // Browser shortcuts with modifiers must be ignored
    assert.equal(p.document.dispatchKey('ArrowLeft', { altKey: true }).defaultPrevented, false);
    assert.equal(p.document.dispatchKey('ArrowRight', { ctrlKey: true }).defaultPrevented, false);
    assert.equal(p.document.dispatchKey('ArrowRight', { metaKey: true }).defaultPrevented, false);
    assert.equal(p.document.dispatchKey('ArrowRight', { shiftKey: true }).defaultPrevented, false);
    assert.equal(p.currentSlide.textContent, '4');

    // Keys inside editable fields must be ignored
    assert.equal(p.document.dispatchKey('ArrowRight', { target: { tagName: 'INPUT' } }).defaultPrevented, false);
    assert.equal(p.currentSlide.textContent, '4');

    // End / Home / ArrowLeft / PageUp
    assert.equal(p.document.dispatchKey('End').defaultPrevented, true);
    assert.equal(p.currentSlide.textContent, '14');
    assert.equal(p.document.dispatchKey('PageUp').defaultPrevented, true);
    assert.equal(p.currentSlide.textContent, '13');
    assert.equal(p.document.dispatchKey('Home').defaultPrevented, true);
    assert.equal(p.currentSlide.textContent, '1');
});
