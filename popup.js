const select = document.querySelector("#set-select");
const startButton = document.querySelector("#start");
const stopButton = document.querySelector("#stop");
const statusNode = document.querySelector("#status");
const answerSets = globalThis.QUIZ_ANSWER_SETS || {};

chrome.storage.local.get(["quizAutomationSession", "quizAutomationStatus"]).then(({ quizAutomationSession, quizAutomationStatus }) => {
  if (quizAutomationStatus?.text) showStatus(quizAutomationStatus.text);
  if (!quizAutomationSession?.enabled || quizAutomationStatus?.done) return;
  startButton.disabled = true;
  stopButton.disabled = false;
  if (!quizAutomationStatus?.text) showStatus("Extension đang chạy. Bấm Dừng để ngắt vòng luyện.");
});

for (const name of Object.keys(answerSets)) {
  const option = document.createElement("option");
  option.value = name;
  option.textContent = name;
  select.append(option);
}

function showStatus(text) {
  statusNode.textContent = text;
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "QUIZ_AUTOMATION_STATUS") return;
  showStatus(message.text);
  if (message.done) {
    startButton.disabled = false;
    stopButton.disabled = true;
  }
});

startButton.addEventListener("click", async () => {
  const setName = select.value;
  const questions = answerSets[setName];
  if (!questions?.length) return showStatus("Bộ đáp án đang trống.");

  startButton.disabled = true;
  stopButton.disabled = false;
  showStatus("Đang kết nối với tab hiện tại…");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("Không tìm thấy tab hiện tại.");
    await chrome.storage.local.set({
      quizAutomationSession: {
        enabled: true,
        stage: "running",
        tabId: tab.id,
        setName,
        questions
      }
    });
    const session = { enabled: true, stage: "running", tabId: tab.id, setName, questions };
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"] });
    const frameResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: (savedSession) => {
        const probe = globalThis.__quizAutoAnswerProbe?.() || {};
        globalThis.__quizAutoAnswerResume?.(savedSession);
        return probe;
      },
      args: [session]
    });
    const targetFrames = frameResults.filter((frame) => frame.result?.hasAllButton || frame.result?.hasQuizControls);
    if (!targetFrames.length) {
      const message = `Đã khởi động bộ dò trong ${frameResults.length} frame; đang chờ giao diện hiển thị nút luyện hoặc câu hỏi.`;
      await chrome.storage.local.set({ quizAutomationStatus: { text: message, done: false, updatedAt: Date.now() } });
      showStatus(message);
    } else {
      showStatus("Đã tìm thấy giao diện luyện thi; đang khởi chạy và sẽ lặp đến khi tiến độ đạt 100%.");
    }
  } catch (error) {
    await chrome.storage.local.remove("quizAutomationSession");
    startButton.disabled = false;
    stopButton.disabled = true;
    showStatus(`Không thể chạy trên trang này: ${error.message}`);
  }
});

stopButton.addEventListener("click", async () => {
  const { quizAutomationSession } = await chrome.storage.local.get("quizAutomationSession");
  await chrome.storage.local.remove("quizAutomationSession");
  if (quizAutomationSession?.tabId) {
    chrome.scripting.executeScript({
      target: { tabId: quizAutomationSession.tabId, allFrames: true },
      func: () => globalThis.__quizAutoAnswerStop?.()
    }).catch(() => {});
  }
  showStatus("Đã gửi yêu cầu dừng.");
});
