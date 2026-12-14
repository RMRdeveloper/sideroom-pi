import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

export const TODO_WIDGET_REFRESH_EVENT = 'sideroom:todo-widget-refreshed';

export function notifyTodoWidgetRefreshed(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
): void {
  pi.events.emit(TODO_WIDGET_REFRESH_EVENT, ctx);
}

export function onTodoWidgetRefreshed(
  pi: ExtensionAPI,
  handler: (ctx: ExtensionContext) => void,
): void {
  pi.events.on(TODO_WIDGET_REFRESH_EVENT, (value) => {
    handler(value as ExtensionContext);
  });
}
