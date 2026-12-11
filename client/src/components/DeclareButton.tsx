import React from "react";
import "./actions.css";

export interface DeclareButtonProps {
  onDeclare: () => void;
  disabled?: boolean;
  size?: "lg" | "md" | "sm";
}

export const DeclareButton: React.FC<DeclareButtonProps> = ({
  onDeclare,
  disabled = false,
  size = "lg",
}) => (
  <button
    type="button"
    className="declare-button"
    data-size={size}
    disabled={disabled}
    onClick={() => {
      if (!disabled) onDeclare();
    }}
  >
    Declare
  </button>
);

export default DeclareButton;
