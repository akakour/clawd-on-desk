"use strict";

const { EVENT_TYPES, APPROVAL_ACTIONS } = require("./types");

function createToast(type, content) {
  return { toast: { type, content } };
}

class ApprovalCallbackHandler {
  constructor(options = {}) {
    this.taskManager = options.taskManager;
    this.isAllowedOperator = options.isAllowedOperator || (() => false);
    this.onUnauthorized = options.onUnauthorized || null;
    this.onResolved = options.onResolved || null;
    this.log = options.log || (() => {});
  }

  handle(event) {
    if (!event || event.eventType !== EVENT_TYPES.BUTTON_ACTION) {
      return createToast("error", "不支持的事件类型");
    }
    if (!event.requestId || !event.action) {
      this.log("approval callback missing requestId or action", event.rawEvent || event);
      return createToast("error", "按钮参数解析失败");
    }
    if (event.action !== APPROVAL_ACTIONS.ALLOW && event.action !== APPROVAL_ACTIONS.DENY) {
      return createToast("error", "不支持的审批动作");
    }
    if (!this.isAllowedOperator(event.operatorId, event)) {
      if (this.onUnauthorized) this.onUnauthorized(event);
      return createToast("error", "无权限执行该操作");
    }
    const task = this.taskManager && this.taskManager.get(event.requestId);
    if (!task) return createToast("info", "该请求已处理或已过期");

    const result = this.taskManager.finish(event.requestId, event.action, {
      source: event.platform,
      operatorId: event.operatorId,
    });
    if (!result.ok) return createToast("info", "该请求已处理或已过期");
    if (this.onResolved) this.onResolved(result.task, event);
    return createToast("success", "已处理");
  }
}

module.exports = {
  ApprovalCallbackHandler,
  createToast,
};
