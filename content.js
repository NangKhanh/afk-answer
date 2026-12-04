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
    const elements = [...document.querySelectorAll("button, input[type=button], input[type=submit], [role=button], a")]
      .filter(visible);
    return elements.find((element) => {
      const text = normalize(element.innerText || element.textContent || element.value || element.getAttribute("aria-label"));
      return names.some((name) => exact
        ? text === normalize(name)
        : text === normalize(name) || text.includes(normalize(name)));
    });
  }

  async function run(setName, questions) {
    stopped = false;
    const runId = ++currentRun;
    const handledQuestions = new Set();
    report(`Đang chạy bộ “${setName}”…`);

    while (!stopped && runId === currentRun) {
      const bodyText = normalize(document.body?.innerText);
      const current = questions.find((item) => {
        const q = normalize(item.question);
        return q && bodyText.includes(q) && !handledQuestions.has(q);
      });

      const questionKey = current ? normalize(current.question) : findQuestionFingerprint();
      if (questionKey && !handledQuestions.has(questionKey)) {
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
        handledQuestions.add(questionKey);
        report(usedFallback
          ? `Không tìm thấy đáp án trong bank; đã chọn lựa chọn 1 (${handledQuestions.size} câu).`
          : `Đã chọn đáp án trong bank (${handledQuestions.size} câu).`);
        await wait(350);
      } else if (!questionKey) {
        report("Không nhận diện được câu hỏi trên trang. Đã dừng để tránh chọn nhầm.", true);
        stopped = true;
        return;
      } else {
        // Chờ nội dung câu hỏi đổi sau thao tác Tiếp, tránh bấm lặp trên cùng câu.
        await wait(500);
        continue;
      }

      if (stopped || runId !== currentRun) break;
      const nextButton = findButton(["Tiếp"], true);
      if (nextButton) {
        nextButton.click();
        await wait(700);
        continue;
      }

      const finishButton = findButton(["Kết thúc luyện thi"]);
      if (finishButton) {
        finishButton.click();
        report("Đã bấm Kết thúc luyện thi.", true);
        stopped = true;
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
    if (message?.type === "QUIZ_AUTOMATION_STOP") {
      stopped = true;
      currentRun++;
      report("Đã dừng theo yêu cầu.", true);
    }
  });
})();
