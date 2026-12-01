(function () {
  const TAGS = "p, span, div, li, a, button, label, small, strong, h1, h2, h3, h4, h5, h6, td";
  const MAX_TEXT_LENGTH = 200;
  const TIME_REGEX = /\b\d{1,2}:\d{2}(:\d{2})?\b/;
  const AMOUNT_REGEX = /(₹|rs\.?|inr|\$|€|£)\s?\d/i;

  const LABELS = {
    fake_urgency: "Fake Urgency",
    scarcity: "Scarcity",
    confirmshaming: "Confirmshaming",
    hidden_costs: "Hidden Costs",
    forced_action: "Forced Action"
  };

  if (!window.dpdBadges) {
    window.dpdBadges = [];
    window.addEventListener("scroll", placeAllBadges, true);
    window.addEventListener("resize", placeAllBadges);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function cleanText(el) {
    return (el.innerText || "").replace(/\s+/g, " ").trim();
  }

  function isVisible(el) {
    if (el.getClientRects().length === 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== "hidden" && style.opacity !== "0";
  }

  function isClickable(el) {
    return el.closest("a, button, [role=button]") !== null;
  }

  function toRegex(pattern) {
    try {
      return new RegExp(pattern, "i");
    } catch (err) {
      console.warn("Bad pattern skipped:", pattern);
      return null;
    }
  }

  // returns the matched phrase, or null
  function matchRule(text, rule) {
    for (const pattern of rule.exclude || []) {
      const re = toRegex(pattern);
      if (re && re.test(text)) return null;
    }
    for (const pattern of rule.patterns) {
      const re = toRegex(pattern);
      if (!re) continue;
      const found = text.match(re);
      if (found) return found[0];
    }
    return null;
  }

  function clearHighlights() {
    window.dpdBadges.forEach((item) => item.badge.remove());
    window.dpdBadges = [];

    document.querySelectorAll("[data-dpd-id]").forEach((el) => {
      const dpdClasses = Array.from(el.classList).filter((c) => c.startsWith("dpd-"));
      dpdClasses.forEach((c) => el.classList.remove(c));
      el.removeAttribute("data-dpd-id");
    });
  }

  function placeBadge(badge, el) {
    const rect = el.getBoundingClientRect();
    badge.style.top = Math.max(rect.top + window.scrollY - 20, 0) + "px";
    badge.style.left = rect.left + window.scrollX + "px";
  }

  function placeAllBadges() {
    window.dpdBadges.forEach((item) => placeBadge(item.badge, item.el));
  }

  function addTooltipLine(tooltip, text, className) {
    const line = document.createElement("div");
    line.className = className;
    line.textContent = text;
    tooltip.appendChild(line);
  }

  function highlight(el, detection) {
    el.classList.add("dpd-highlight", "dpd-cat-" + detection.category);

    const badge = document.createElement("span");
    badge.className = "dpd-badge dpd-cat-" + detection.category;
    badge.textContent = LABELS[detection.category] || detection.category;

    const tooltip = document.createElement("span");
    tooltip.className = "dpd-tooltip";
    addTooltipLine(tooltip, LABELS[detection.category] + " - " + Math.round(detection.confidence * 100) + "% confidence", "dpd-tooltip-title");
    addTooltipLine(tooltip, detection.reason, "dpd-tooltip-reason");
    badge.appendChild(tooltip);

    badge.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      badge.classList.toggle("dpd-open");
    });

    document.body.appendChild(badge);
    placeBadge(badge, el);
    window.dpdBadges.push({ badge, el });
  }

  async function scan(rulesData) {
    clearHighlights();

    const candidates = [];
    document.querySelectorAll(TAGS).forEach((el) => {
      if (el.closest(".dpd-badge")) return;
      const text = cleanText(el);
      if (!text || text.length > MAX_TEXT_LENGTH) return;
      if (!isVisible(el)) return;
      candidates.push({ el, text });
    });

    let matches = [];
    rulesData.rules.forEach((rule) => {
      candidates.forEach((c) => {
        if (rule.clickableOnly && !isClickable(c.el)) return;
        if (rule.needsAmount && !AMOUNT_REGEX.test(c.text)) return;
        const matched = matchRule(c.text, rule);
        if (matched) {
          matches.push({ el: c.el, text: c.text, rule, matched });
        }
      });
    });

    // a parent and its child both match the same text, keep only the child
    matches = matches.filter((m) => {
      return !matches.some((other) =>
        other !== m &&
        other.el !== m.el &&
        other.rule.category === m.rule.category &&
        m.el.contains(other.el)
      );
    });

    const timeMatches = matches.filter((m) => TIME_REGEX.test(m.matched));
    if (timeMatches.length > 0) {
      await sleep(1200);
      timeMatches.forEach((m) => {
        m.isLiveTimer = cleanText(m.el) !== m.text;
      });
    }

    const scanTime = Date.now();
    return matches.map((m, index) => {
      const id = "dpd-" + scanTime + "-" + index;
      let confidence = m.rule.weight;
      let reason = m.rule.reason + ' (matched "' + m.matched + '")';

      if (m.isLiveTimer === true) {
        confidence += 0.3;
        reason += ". The timer is counting down live.";
      } else if (m.isLiveTimer === false) {
        reason += ". The time did not change during the check.";
      }

      if (m.rule.clickableOnly) {
        confidence += 0.15;
        reason += ". Found on a clickable decline option.";
      }

      confidence = Math.min(confidence, 0.99);

      const detection = {
        id: id,
        category: m.rule.category,
        text: m.text,
        confidence: Math.round(confidence * 100) / 100,
        reason: reason,
        ruleId: m.rule.id,
        rulesVersion: rulesData.version,
        selector: '[data-dpd-id="' + id + '"]'
      };

      m.el.setAttribute("data-dpd-id", id);
      highlight(m.el, detection);
      return detection;
    });
  }

  function focusDetection(id) {
    const el = document.querySelector('[data-dpd-id="' + id + '"]');
    if (!el) return false;

    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("dpd-flash");
    setTimeout(() => el.classList.remove("dpd-flash"), 1600);
    return true;
  }

  window.dpdScan = scan;
  window.dpdFocus = focusDetection;
  window.dpdClear = clearHighlights;
})();
