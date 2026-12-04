const SESSION_KEY = "quizAutomationSession";

async function getSession() {
  const result = await chrome.storage.local.get(SESSION_KEY);
  return result[SESSION_KEY];
}

function reportStatus(text, done = false) {
  chrome.storage.local.set({ quizAutomationStatus: { text, done, updatedAt: Date.now() } }).catch(() => {});
  chrome.runtime.sendMessage({ type: "QUIZ_AUTOMATION_STATUS", text, done }).catch(() => {});
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "QUIZ_AUTOMATION_STOP_SESSION") {
    chrome.storage.local.remove(SESSION_KEY);
    return;
  }

  if (message?.type === "QUIZ_AUTOMATION_CYCLE_FINISHED") {
    (async () => {
      const session = await getSession();
      const tabId = sender.tab?.id ?? session?.tabId;
      if (!session?.enabled || tabId !== session.tabId) {
        sendResponse({ ok: false, error: "Không còn phiên chạy đang hoạt động." });
        return;
      }

      // If the site's finish action navigates to the topic page, onUpdated resumes there.
      // Otherwise the content script reloads the current page after receiving this ack.
      session.stage = "waiting_after_reload";
      await chrome.storage.local.set({ [SESSION_KEY]: session });
      sendResponse({ ok: true });
    })().catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "complete") return;
  (async () => {
    const session = await getSession();
    if (!session?.enabled || session.tabId !== tabId || session.stage !== "waiting_after_reload") return;

    session.stage = "resuming";
    await chrome.storage.local.set({ [SESSION_KEY]: session });
    reportStatus("Trang đã tải lại. Đang khởi động tiếp vòng luyện…");
    try {
      const injectedFrames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
      const dispatchResults = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: (savedSession) => {
          const resume = globalThis.__quizAutoAnswerResume;
          const probe = globalThis.__quizAutoAnswerProbe?.() || { hasResumeHandler: typeof resume === "function" };
          resume?.(savedSession);
          return probe;
        },
        args: [session]
      });
      const targetFrames = dispatchResults.filter((item) => item.result?.hasAllButton || item.result?.hasQuizControls);
      if (!targetFrames.length) {
        const frameCount = Math.max(injectedFrames.length, dispatchResults.length);
        reportStatus(`Đã khởi động bộ dò trong ${frameCount} frame; đang chờ giao diện hiển thị nút luyện hoặc câu hỏi.`);
      }
    } catch (error) {
      session.stage = "resume_failed";
      await chrome.storage.local.set({ [SESSION_KEY]: session });
      reportStatus(`Không thể tiếp tục sau khi tải lại: ${error.message}. Bấm Dừng rồi Start để thử lại.`, true);
    }
  })();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const session = await getSession();
  if (session?.tabId === tabId) await chrome.storage.local.remove(SESSION_KEY);
});
