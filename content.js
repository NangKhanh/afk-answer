(() => {
  if (globalThis.__quizAutoAnswerInstalled) return;
  globalThis.__quizAutoAnswerInstalled = true;

  let stopped = true;
  let currentRun = 0;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const normalize = (value) => (value || "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("vi");

  function report(text, done = false) {
    chrome.storage.local.set({
      quizAutomationStatus: { text, done, updatedAt: Date.now() }
    }).catch(() => {});
    chrome.runtime.sendMessage({ type: "QUIZ_AUTOMATION_STATUS", text, done }).catch(() => {});
  }

  function visible(element) {
    if (!element) return false;
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
  }

  function findQuestionText() {
    const selectors = ["[class*=question]", "[id*=question]", "h1", "h2", "h3", "p"];
    const candidates = [...document.querySelectorAll(selectors.join(","))]
      .filter(visible)
      .map((element) => (element.innerText || element.textContent || "").trim())
      .filter((text) => text.length > 25 && text.length < 1200);
    // Prefer the longest likely question block; the dataset match is checked by the caller.
    return candidates;
  }

  function findQuestionImage(element) {
    let container = element;
    let nearestImageUrl = null;
    for (let depth = 0; container && depth <= 6; depth++, container = container.parentElement) {
      const images = [
        ...(container.matches?.("img") ? [container] : []),
        ...container.querySelectorAll("img")
      ].filter(visible);
      for (const image of images) {
        const url = image.currentSrc || image.getAttribute("data-src") || image.src;
        if (!url) continue;
        nearestImageUrl ||= url;
        const bounds = image.getBoundingClientRect();
        if (Math.max(image.naturalWidth, bounds.width) >= 80 && Math.max(image.naturalHeight, bounds.height) >= 60) {
          return url;
        }
      }
    }
    return nearestImageUrl;
  }

  function findCurrentQuestion() {
    const selectors = ["[class*=question]", "[id*=question]", "h1", "h2", "h3", "p"];
    const candidates = [...document.querySelectorAll(selectors.join(","))]
      .filter(visible)
      .map((element) => {
        const text = (element.innerText || element.textContent || "").trim();
        const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
        const className = typeof element.className === "string" ? element.className : "";
        const questionClass = /question/i.test(`${className} ${element.id || ""}`);
        return { text, lines, questionClass, tag: element.tagName, element };
      })
      .filter(({ text, lines }) => text.length >= 20 && text.length <= 1200 && lines.length <= 3)
      .filter(({ text }) => !/câu trả lời chính xác là|phản hồi:/i.test(text))
      .filter(({ text }) => !/^\s*\d+\s*[-.)]/.test(text));

    candidates.sort((a, b) => {
      const score = (item) => (item.questionClass ? 10000 : 0) +
        (item.tag === "P" || /^H[1-3]$/.test(item.tag) ? 2000 : 0) - item.text.length;
      return score(b) - score(a);
    });

    const candidate = candidates[0];
    return candidate ? {
      text: candidate.text,
      imageUrl: findQuestionImage(candidate.element),
      element: candidate.element
    } : null;
  }

  function normalizeImageUrl(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value, location.href);
      url.hash = "";
      return url.href;
    } catch {
      return value.trim();
    }
  }

  function sameImageUrl(a, b) {
    const left = normalizeImageUrl(a);
    const right = normalizeImageUrl(b);
    return Boolean(left && right && left === right);
  }

  function unambiguousBankEntry(entries) {
    if (!entries.length) return null;
    const answers = new Set(entries.map((entry) => normalize(entry.answer)));
    return answers.size === 1 ? entries[0] : null;
  }

  function addToIndex(index, key, entry) {
    if (!key) return;
    const entries = index.get(key);
    if (entries) entries.push(entry);
    else index.set(key, [entry]);
  }

  // Convert the existing array bank to lookup maps once per run. Keeping buckets
  // preserves duplicate question/image keys without editing the source bank.
  function buildAnswerIndex(questions) {
    const index = {
      byImageUrl: new Map(),
      byQuestion: new Map(),
      byQuestionWithoutImage: new Map()
    };

    for (const entry of questions) {
      const questionKey = normalize(entry.question);
      const imageKey = normalizeImageUrl(entry.imageUrl);
      addToIndex(index.byQuestion, questionKey, entry);
      if (imageKey) addToIndex(index.byImageUrl, imageKey, entry);
      else addToIndex(index.byQuestionWithoutImage, questionKey, entry);
    }
    return index;
  }

  function findBankEntry(currentQuestion, index) {
    if (!currentQuestion?.text) return null;
    const textKey = normalize(currentQuestion.text);
    const textMatches = index.byQuestion.get(textKey) || [];
    const liveImageUrl = normalizeImageUrl(currentQuestion.imageUrl);

    if (liveImageUrl) {
      const imageMatches = index.byImageUrl.get(liveImageUrl) || [];
      if (imageMatches.length) {
        const sameQuestion = imageMatches.filter((entry) => normalize(entry.question) === textKey);
        return unambiguousBankEntry(sameQuestion.length ? sameQuestion : imageMatches);
      }

      // Text fallback is only safe for bank rows that do not have an image URL.
      const textOnlyEntries = index.byQuestionWithoutImage.get(textKey) || [];
      return unambiguousBankEntry(textOnlyEntries);
    }

    // No image on the live question: prefer text-only bank rows. If the bank has
    // only image variants, use text only when all matching variants agree.
    const textOnlyEntries = index.byQuestionWithoutImage.get(textKey) || [];
    return unambiguousBankEntry(textOnlyEntries.length ? textOnlyEntries : textMatches);
  }

  function currentQuestionKey(question) {
    if (!question?.text) return "";
    return `${normalize(question.text)}\u0000${normalizeImageUrl(question.imageUrl)}`;
  }

  function currentQuestionPosition() {
    const bodyText = document.body?.innerText || "";
    const progress = bodyText.match(/câu hỏi\s*:\s*(\d+)\s*\/\s*(\d+)/i);
    if (progress) return `${progress[1]}/${progress[2]}`;
    const numberedQuestion = bodyText.match(/(?:^|\n)\s*(\d+)\s*\.\s*câu hỏi/i);
    return numberedQuestion?.[1] || "";
  }

  function optionIsSelected(option) {
    const element = option?.input || option?.element;
    if (!element) return false;
    if (element.checked === true || element.getAttribute("aria-checked") === "true") return true;
    if (element.closest?.('[aria-checked="true"]')) return true;
    return Boolean(element.classList?.contains("selected") || element.classList?.contains("checked"));
  }

  async function waitForOptionSelected(option, runId) {
    const deadline = Date.now() + 500;
    while (!stopped && runId === currentRun && Date.now() < deadline) {
      if (optionIsSelected(option)) return true;
      await wait(50);
    }
    // Some custom radio controls do not expose checked state. The click was still dispatched.
    return !stopped && runId === currentRun;
  }

  async function waitForQuestionChange(previousQuestion, runId) {
    const previousKey = currentQuestionKey(previousQuestion);
    const previousPosition = currentQuestionPosition();
    const deadline = Date.now() + 7000;
    while (!stopped && runId === currentRun && Date.now() < deadline) {
      const currentQuestion = findCurrentQuestion();
      const currentKey = currentQuestionKey(currentQuestion);
      const currentPosition = currentQuestionPosition();
      const questionChanged = currentQuestion &&
        (currentKey !== previousKey || (currentPosition && currentPosition !== previousPosition));
      if (questionChanged && findFirstAnswerOption()) {
        // The prompt can render before its radio controls. Require both to remain ready
        // through one polling interval before the next bank lookup.
        await wait(200);
        const settledQuestion = findCurrentQuestion();
        const settledKey = currentQuestionKey(settledQuestion);
        const settledPosition = currentQuestionPosition();
        const stillOnNewQuestion = settledQuestion &&
          (settledKey !== previousKey || (settledPosition && settledPosition !== previousPosition));
        if (stillOnNewQuestion && findFirstAnswerOption()) return true;
      }
      await wait(200);
    }
    return false;
  }

  function findQuestionFingerprint() {
    return findQuestionText()
      .filter((text) => !/^\s*(câu hỏi chọn một đáp án|câu hỏi\s*:)/i.test(text))
      .sort((a, b) => b.length - a.length)
      .map(normalize)[0] || "";
  }

  function findAnswerOption(answerText) {
    const wanted = normalize(answerText);
    const labels = [...document.querySelectorAll("label")].filter(visible);
    for (const label of labels) {
      const text = normalize(label.innerText || label.textContent);
      if (text === wanted || text.includes(wanted) || wanted.includes(text)) {
        return { element: label, input: label.querySelector('input[type="radio"]') || (label.htmlFor && document.getElementById(label.htmlFor)) };
      }
    }

    const radios = [...document.querySelectorAll('input[type="radio"], [role="radio"]')].filter(visible);
    for (const radio of radios) {
      const label = radio.closest("label") || (radio.id && document.querySelector(`label[for="${CSS.escape(radio.id)}"]`));
      const text = normalize(label?.innerText || label?.textContent || radio.getAttribute("aria-label"));
      if (text === wanted || text.includes(wanted) || wanted.includes(text)) return { element: label || radio, input: radio };
    }
    return null;
  }

  function findFirstAnswerOption() {
    const options = [];
    const seen = new Set();
    for (const label of [...document.querySelectorAll("label")].filter(visible)) {
      const input = label.querySelector('input[type="radio"]') ||
        (label.htmlFor && document.getElementById(label.htmlFor));
      if (input && !seen.has(input)) {
        seen.add(input);
        options.push({ element: label, input });
      }
    }

    for (const radio of [...document.querySelectorAll('input[type="radio"], [role="radio"]')]) {
      const label = radio.closest("label") ||
        (radio.id && document.querySelector(`label[for="${CSS.escape(radio.id)}"]`));
      const option = label && visible(label) ? { element: label, input: radio } : (visible(radio) ? { element: radio, input: radio } : null);
      if (option && !seen.has(radio)) {
        seen.add(radio);
        options.push(option);
      }
    }
    return options[0] || null;
  }

  function findButton(names, exact = false) {
    const matches = (value) => {
      const text = normalize(value);
      return names.some((name) => exact
        ? text === normalize(name)
        : text === normalize(name) || text.includes(normalize(name)));
    };
    const elements = [...document.querySelectorAll("button, input[type=button], input[type=submit], [role=button], a, div, span")]
      .filter(visible)
      .sort((a, b) => {
        const aText = a.innerText || a.textContent || a.value || "";
        const bText = b.innerText || b.textContent || b.value || "";
        return aText.length - bText.length;
      });
    const knownElement = elements.find((element) => matches(element.innerText || element.textContent || element.value || element.getAttribute("aria-label")));
    if (knownElement) return knownElement;

    // Fallback for custom tags that are clickable but aren't button, link, div, or span.
    const bodyText = document.body?.innerText || "";
    if (!names.some((name) => normalize(bodyText).includes(normalize(name)))) return null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = walker.nextNode())) {
      if (!matches(textNode.nodeValue)) continue;
      let element = textNode.parentElement;
      while (element && element !== document.body) {
        if (visible(element) && matches(element.innerText || element.textContent)) return element;
        element = element.parentElement;
      }
    }
    const customElement = [...document.querySelectorAll("*")]
      .filter(visible)
      .sort((a, b) => (a.innerText || a.textContent || "").length - (b.innerText || b.textContent || "").length)
      .find((element) => matches(element.innerText || element.textContent));
    return customElement || null;
  }

  function learningProgressIs100() {
    const pageText = document.body?.innerText || "";
    const progressTitle = "Tiến độ theo thời gian luyện";
    const titleAt = pageText.toLocaleLowerCase("vi").indexOf(progressTitle.toLocaleLowerCase("vi"));
    if (titleAt >= 0) {
      const nearbyText = pageText.slice(titleAt, titleAt + 220);
      const match = nearbyText.match(/(\d+(?:[.,]\d+)?)\s*%/);
      if (match && Number(match[1].replace(",", ".")) >= 100) return true;
    }

    for (const bar of document.querySelectorAll('[role="progressbar"], progress')) {
      if (!visible(bar)) continue;
      const value = Number(bar.getAttribute("aria-valuenow") ?? bar.value);
      const max = Number(bar.getAttribute("aria-valuemax") ?? bar.max ?? 100);
      if (Number.isFinite(value) && Number.isFinite(max) && max > 0 && value >= max) return true;
      const match = (bar.innerText || bar.textContent || "").match(/(\d+(?:[.,]\d+)?)\s*%/);
      if (match && Number(match[1].replace(",", ".")) >= 100) return true;
    }
    return false;
  }

  function stopContinuousRun(text) {
    stopped = true;
    currentRun++;
    report(text, true);
    chrome.runtime.sendMessage({ type: "QUIZ_AUTOMATION_STOP_SESSION" }).catch(() => {});
  }

  async function waitForQuestionReady() {
    for (let attempt = 0; attempt < 120 && !stopped; attempt++) {
      if (learningProgressIs100()) {
        stopContinuousRun("Tiến độ luyện đã đạt 100%. Extension đã tự dừng.");
        return false;
      }
      if (findQuestionFingerprint() && findFirstAnswerOption()) return true;
      await wait(500);
    }
    return false;
  }

  async function waitForStartTarget() {
    for (let attempt = 0; attempt < 120 && !stopped; attempt++) {
      if (learningProgressIs100()) return { complete: true };
      const allButton = findButton(["Luyện tất cả"]);
      const inQuiz = Boolean(findQuestionFingerprint() && findFirstAnswerOption());
      if (allButton || inQuiz) return { allButton, inQuiz };
      if (attempt === 0) report("Đang chờ giao diện sau khi tải lại…");
      await wait(500);
    }
    return null;
  }

  async function resumeContinuousRun(session) {
    stopped = false;
    const target = await waitForStartTarget();
    if (target?.complete) {
      stopContinuousRun("Tiến độ luyện đã đạt 100%. Extension đã tự dừng.");
      return;
    }
    if (!target) {
      if (!stopped && window.top === window) report("Đã chờ 60 giây sau reload nhưng chưa thấy text nút Luyện tất cả hoặc câu hỏi.");
      return;
    }

    if (target.allButton) {
      report("Đã tải lại trang. Đang bấm Luyện tất cả…");
      target.allButton.scrollIntoView?.({ block: "center", inline: "center" });
      target.allButton.click();
    }

    const ready = target.inQuiz || await waitForQuestionReady();
    if (!ready) {
      if (!stopped) {
        report("Đã chờ 60 giây nhưng chưa nhận diện được câu hỏi sau Luyện tất cả. Phiên vẫn được giữ; bấm Dừng rồi Start để thử lại.");
      }
      return;
    }
    run(session.setName, session.questions || []);
  }

  async function run(setName, questions) {
    stopped = false;
    const runId = ++currentRun;
    let answeredCount = 0;
    const answerIndex = buildAnswerIndex(questions);
    report(`Đang chạy bộ “${setName}”… Đã tạo index cho ${questions.length} câu.`);

    while (!stopped && runId === currentRun) {
      const liveQuestion = findCurrentQuestion();
      const current = findBankEntry(liveQuestion, answerIndex);
      const questionKey = currentQuestionKey(liveQuestion) || findQuestionFingerprint();
      if (!questionKey) {
        report("Không nhận diện được câu hỏi trên trang. Đã dừng để tránh chọn nhầm.", true);
        stopped = true;
        return;
      }

      let option = current ? findAnswerOption(current.answer) : null;
      let usedFallback = false;
      if (!option) {
        option = findFirstAnswerOption();
        usedFallback = true;
      }
      if (!option) {
        report("Không tìm thấy đáp án trong bank hoặc lựa chọn nào trên trang. Đã dừng.", true);
        stopped = true;
        return;
      }

      if (option.input && "checked" in option.input) option.input.click();
      else option.element.click();

      await waitForOptionSelected(option, runId);
      if (stopped || runId !== currentRun) return;

      answeredCount++;
      const matchMethod = current
        ? (normalizeImageUrl(liveQuestion.imageUrl) && sameImageUrl(current.imageUrl, liveQuestion.imageUrl)
          ? "theo imageUrl"
          : "theo text câu hỏi")
        : "dự phòng lựa chọn 1";
      report(usedFallback
        ? `Không tìm thấy đáp án phù hợp trong bank; đã chọn lựa chọn 1 (${answeredCount} câu).`
        : `Đã chọn đáp án ${matchMethod} (${answeredCount} câu).`);

      if (stopped || runId !== currentRun) break;
      const nextButton = findButton(["Tiếp"], true);
      if (nextButton) {
        nextButton.click();
        if (!await waitForQuestionChange(liveQuestion, runId)) {
          report("Đã bấm Tiếp nhưng chưa thấy câu mới cùng lựa chọn tải xong sau 7 giây. Đã dừng.", true);
          stopped = true;
          return;
        }
        continue;
      }

      const finishButton = findButton(["Kết thúc luyện thi"]);
      if (finishButton) {
        try {
          const response = await chrome.runtime.sendMessage({ type: "QUIZ_AUTOMATION_CYCLE_FINISHED" });
          if (!response?.ok) {
            stopContinuousRun(response?.error || "Không lưu được trạng thái tiếp tục.");
            return;
          }
          if (runId !== currentRun || stopped) return;
          report("Đã lưu trạng thái vòng tiếp theo. Đang kết thúc đề…");
          finishButton.click();
          stopped = true;
          await wait(1500);
          // The finish action may navigate on its own; this reload is the fallback for SPA pages.
          if (runId === currentRun) window.location.reload();
        } catch (error) {
          stopContinuousRun(`Không thể chuẩn bị vòng tiếp theo: ${error.message}`);
        }
        return;
      }

      report("Không tìm thấy nút Tiếp hoặc Kết thúc luyện thi. Đã dừng.", true);
      stopped = true;
      return;
    }
    if (runId === currentRun) report("Đã dừng.", true);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "QUIZ_AUTOMATION_START") run(message.setName, message.questions || []);
    if (message?.type === "QUIZ_AUTOMATION_RESUME") resumeContinuousRun(message.session);
    if (message?.type === "QUIZ_AUTOMATION_STOP") {
      stopped = true;
      currentRun++;
      report("Đã dừng theo yêu cầu.", true);
      chrome.runtime.sendMessage({ type: "QUIZ_AUTOMATION_STOP_SESSION" }).catch(() => {});
    }
  });

  globalThis.__quizAutoAnswerResume = resumeContinuousRun;
  globalThis.__quizAutoAnswerProbe = () => ({
    hasResumeHandler: true,
    hasAllButton: Boolean(findButton(["Luyện tất cả"])),
    hasQuizControls: Boolean(findQuestionFingerprint() && findFirstAnswerOption()),
    isTopFrame: window.top === window,
    url: location.href
  });
  globalThis.__quizAutoAnswerStop = () => {
    stopped = true;
    currentRun++;
    report("Đã dừng theo yêu cầu.", true);
    chrome.runtime.sendMessage({ type: "QUIZ_AUTOMATION_STOP_SESSION" }).catch(() => {});
  };
})();
