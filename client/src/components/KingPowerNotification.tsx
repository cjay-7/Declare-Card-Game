// client/src/components/KingPowerNotification.tsx
import React, { useEffect, useState } from "react";
import { useGameContext } from "../contexts/GameContext";
import Card from "./Card";
import { Icon } from "./Icon";

const KingPowerNotification: React.FC = () => {
  const {
    kingPowerReveal,
    handleConfirmKingPowerSwap,
    handleCancelKingPowerSwap,
  } = useGameContext();
  const [timeLeft, setTimeLeft] = useState(6000);

  // Auto-close timer effect
  useEffect(() => {
    if (!kingPowerReveal?.showConfirmation) return;

    setTimeLeft(6000); // Reset timer when dialog opens

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          // Auto-cancel when time runs out
          handleCancelKingPowerSwap();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [kingPowerReveal?.showConfirmation, handleCancelKingPowerSwap]);

  if (!kingPowerReveal) return null;

  return (
    <>
      <style>
        {`
          .king-power-card-container > div {
            background-color: rgba(255, 255, 255, 0.1) !important;
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.2) !important;
          }
        `}
      </style>
      <div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "var(--ink)",
          zIndex: 99999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "16px",
        }}
      >
        <div
          style={{
            backgroundColor: "var(--power-seen)",
            color: "var(--ink)",
            borderRadius: "12px",
            padding: "32px",
            maxWidth: "800px",
            width: "100%",
            border: "4px solid var(--ink)",
            boxShadow: "0 6px 0 var(--ink)",
          }}
        >
          {/* Header */}
          <div style={{ textAlign: "center", marginBottom: "24px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: "16px",
              }}
            >
              <span style={{ marginRight: "12px", display: "inline-flex" }}>
                <Icon name="crown" size={40} />
              </span>
              <h2
                style={{
                  fontSize: "2rem",
                  fontWeight: "bold",
                  color: "var(--ink)",
                  margin: 0,
                }}
              >
                King Power Active!
              </h2>
              <span style={{ marginLeft: "12px", display: "inline-flex" }}>
                <Icon name="crown" size={40} />
              </span>
            </div>
            <p style={{ color: "var(--ink)", fontSize: "1.25rem", margin: "8px 0" }}>
              <span style={{ fontWeight: "bold" }}>
                {kingPowerReveal.powerUserName}
              </span>{" "}
              {kingPowerReveal.showConfirmation
                ? "can see both cards and must decide whether to swap"
                : "is revealing cards before the swap"}
            </p>
          </div>

          {/* Cards Being Revealed */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "32px",
              marginBottom: "24px",
              position: "relative",
            }}
          >
            {/* Card 1 */}
            <div style={{ textAlign: "center" }}>
              <h3
                style={{
                  color: "var(--ink)",
                  fontWeight: "bold",
                  marginBottom: "12px",
                  fontSize: "1.125rem",
                }}
              >
                {kingPowerReveal.card1.playerName}'s Card
              </h3>
              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  marginBottom: "8px",
                }}
              >
                <div
                  style={{
                    transform: "scale(1.25)",
                    backgroundColor: "var(--ink)",
                    borderRadius: "8px",
                    padding: "8px",
                    border: "2px solid var(--on-primary)",
                  }}
                  className="king-power-card-container"
                >
                  <Card
                    suit={kingPowerReveal.card1.card.suit}
                    rank={kingPowerReveal.card1.card.rank}
                    isRevealed={true}
                    isHighlighted={true}
                    animate="reveal"
                  />
                </div>
              </div>
              <div style={{ color: "var(--ink)", fontWeight: "600" }}>
                {kingPowerReveal.card1.card.rank} of{" "}
                {kingPowerReveal.card1.card.suit}
              </div>
            </div>

            {/* Swap Arrow */}
            <div
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                transform: "translate(-50%, -50%)",
                fontSize: "3rem",
                color: "var(--ink)",
              }}
            >
              <Icon name="swap" size={48} />
            </div>

            {/* Card 2 */}
            <div style={{ textAlign: "center" }}>
              <h3
                style={{
                  color: "var(--ink)",
                  fontWeight: "bold",
                  marginBottom: "12px",
                  fontSize: "1.125rem",
                }}
              >
                {kingPowerReveal.card2.playerName}'s Card
              </h3>
              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  marginBottom: "8px",
                }}
              >
                <div
                  style={{
                    transform: "scale(1.25)",
                    backgroundColor: "var(--ink)",
                    borderRadius: "8px",
                    padding: "8px",
                    border: "2px solid var(--on-primary)",
                  }}
                  className="king-power-card-container"
                >
                  <Card
                    suit={kingPowerReveal.card2.card.suit}
                    rank={kingPowerReveal.card2.card.rank}
                    isRevealed={true}
                    isHighlighted={true}
                    animate="reveal"
                  />
                </div>
              </div>
              <div style={{ color: "var(--ink)", fontWeight: "600" }}>
                {kingPowerReveal.card2.card.rank} of{" "}
                {kingPowerReveal.card2.card.suit}
              </div>
            </div>
          </div>

          {/* Message */}
          <div style={{ textAlign: "center" }}>
            <div
              style={{
                backgroundColor: "var(--cream)",
                borderRadius: "8px",
                padding: "16px",
                border: "2px solid var(--on-primary)",
                marginBottom: "16px",
              }}
            >
              {kingPowerReveal.showConfirmation ? (
                <>
                  <p
                    style={{
                      color: "var(--ink)",
                      fontSize: "1.125rem",
                      fontWeight: "600",
                      marginBottom: "8px",
                    }}
                  >
                    {kingPowerReveal.message}
                  </p>
                  <div
                    style={{
                      color: "var(--ink)",
                      fontSize: "0.875rem",
                      marginBottom: "16px",
                    }}
                  >
                    Auto-cancels in {timeLeft} seconds
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: "16px",
                      justifyContent: "center",
                    }}
                  >
                    <button
                      onClick={handleConfirmKingPowerSwap}
                      style={{
                        backgroundColor: "var(--power-peek)",
                        color: "var(--ink)",
                        padding: "8px 24px",
                        minHeight: "44px",
                        borderRadius: "8px",
                        fontWeight: "bold",
                        border: "none",
                        cursor: "pointer",
                        fontSize: "1rem",
                      }}
                    >
                      <Icon name="check" size={16} /> Confirm Swap
                    </button>
                    <button
                      onClick={handleCancelKingPowerSwap}
                      style={{
                        backgroundColor: "var(--declare)",
                        color: "var(--ink)",
                        padding: "8px 24px",
                        minHeight: "44px",
                        borderRadius: "8px",
                        fontWeight: "bold",
                        border: "none",
                        cursor: "pointer",
                        fontSize: "1rem",
                      }}
                    >
                      <Icon name="cross" size={16} /> Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p
                    style={{
                      color: "var(--ink)",
                      fontSize: "1.125rem",
                      fontWeight: "600",
                      marginBottom: "8px",
                    }}
                  >
                    <Icon name="refresh" size={16} /> Swapping in progress...
                  </p>
                  <p style={{ color: "var(--ink)", fontSize: "0.875rem" }}>
                    Both cards are revealed as required by the King power. The
                    swap will complete automatically.
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Power Description */}
          <div style={{ marginTop: "16px", textAlign: "center" }}>
            <div style={{ color: "var(--ink)", fontSize: "0.75rem" }}>
              <strong>King Power:</strong> Allows seen swap - both cards are
              revealed before swapping
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default KingPowerNotification;
