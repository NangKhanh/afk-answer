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

  function findButton(names) {
    const elements = [...document.querySelectorAll("button, input[type=button], input[type=submit], [role=button], a")]
      .filter(visible);
    return elements.find((element) => {
      const text = normalize(element.innerText || element.textContent || element.value || element.getAttribute("aria-label"));
      return names.some((name) => text === normalize(name) || text.includes(normalize(name)));
    });
  }

  async function run(setName, questions) {
    stopped = false;
    const runId = ++currentRun;
    const doneQuestions = new Set();
    report(`Đang chạy bộ “${setName}”…`);

    while (!stopped && runId === currentRun) {
      const bodyText = normalize(document.body?.innerText);
      const current = questions.find((item) => {
        const q = normalize(item.question);
        return q && bodyText.includes(q) && !doneQuestions.has(q);
      });

      if (current) {
        const q = normalize(current.question);
        // Verify the question appears in a visible question-like element to reduce accidental matches.
        const hasVisibleQuestion = findQuestionText().some((text) => normalize(text).includes(q));
        const option = findAnswerOption(current.answer);
        if (!hasVisibleQuestion || !option) {
          report(`Chưa nhận diện được câu hỏi hoặc đáp án: “${current.question.slice(0, 70)}…”`, true);
          stopped = true;
          return;
        }

        if (option.input && "checked" in option.input) {
          option.input.click();
        } else {
          option.element.click();
        }
        doneQuestions.add(q);
        report(`Đã chọn đáp án (${doneQuestions.size}/${questions.length}).`);
        await wait(350);
      }

      if (stopped || runId !== currentRun) break;
      const nextButton = findButton(["Tiếp", "Câu tiếp", "Tiếp theo"]);
      if (nextButton) {
        if (!current) {
          report("Câu hiện tại không có trong bộ đáp án. Đã dừng để tránh bỏ qua câu.", true);
          stopped = true;
          return;
        }
        nextButton.click();
        await wait(700);
        continue;
      }

      const finishButton = findButton(["Kết thúc luyện thi"]);
      if (finishButton) {
        if (doneQuestions.size !== questions.length) {
          report(`Nút Tiếp đã biến mất nhưng mới xử lý ${doneQuestions.size}/${questions.length} câu trong bộ đáp án. Đã dừng, chưa kết thúc bài thi.`, true);
          stopped = true;
          return;
        }
        finishButton.click();
        report("Đã bấm Kết thúc luyện thi.", true);
        stopped = true;
        return;
      }

      if (!current) {
        report("Không tìm thấy câu hỏi trong bộ đáp án hoặc nút Tiếp/Kết thúc. Đã dừng để tránh thao tác nhầm.", true);
        stopped = true;
        return;
      }
      await wait(600);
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
