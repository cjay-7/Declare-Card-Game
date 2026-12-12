import React, { useState, useEffect } from "react";
import { Icon, type IconName } from "./Icon";
import "./notifications.css";

export type NotificationType = "info" | "success" | "warning" | "error";

export interface Notification {
  id: string;
  message: string;
  type: NotificationType;
  duration?: number;
}

interface NotificationSystemProps {
  notifications: Notification[];
  removeNotification: (id: string) => void;
}

const NotificationSystem: React.FC<NotificationSystemProps> = ({
  notifications,
  removeNotification,
}) => {
  return (
    <div role="status" aria-live="polite" className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-md">
      {notifications.map((notification) => (
        <NotificationToast
          key={notification.id}
          notification={notification}
          onDismiss={() => removeNotification(notification.id)}
        />
      ))}
    </div>
  );
};

interface NotificationToastProps {
  notification: Notification;
  onDismiss: () => void;
}

const NotificationToast: React.FC<NotificationToastProps> = ({
  notification,
  onDismiss,
}) => {
  useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss();
    }, notification.duration || 5000);

    return () => clearTimeout(timer);
  }, [notification, onDismiss]);

  const accent = {
    info: "var(--power-spy)",
    success: "var(--power-peek)",
    warning: "var(--power-seen)",
    error: "var(--declare)",
  }[notification.type];

  const iconName: IconName = {
    info: "info",
    success: "check",
    warning: "warning",
    error: "cross",
  }[notification.type] as IconName;

  return (
    <div
      role={notification.type === "error" ? "alert" : undefined}
      className="bg-surface-container-high text-on-surface p-3 rounded-lg animate-slideIn flex items-center border-l-4"
      style={{ borderLeftColor: accent, boxShadow: "var(--shadow-card)" }}
    >
      <div className="mr-3" style={{ color: accent }}>
        <Icon name={iconName} size={24} />
      </div>
      <div className="flex-grow">{notification.message}</div>
      <button
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="ml-3 min-h-[44px] min-w-[44px] flex items-center justify-center text-on-surface-variant hover:text-on-surface"
      >
        <Icon name="cross" size={20} />
      </button>
    </div>
  );
};

// Hook for using notifications
export const useNotifications = () => {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const addNotification = (notification: Omit<Notification, "id">) => {
    const id = Math.random().toString(36).substring(2, 9);
    setNotifications((prev) => [...prev, { ...notification, id }]);
    return id;
  };

  const removeNotification = (id: string) => {
    setNotifications((prev) =>
      prev.filter((notification) => notification.id !== id)
    );
  };

  return {
    notifications,
    addNotification,
    removeNotification,
  };
};

export default NotificationSystem;
