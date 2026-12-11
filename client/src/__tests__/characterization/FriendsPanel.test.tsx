import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

type TestUser = { id: string; email: string | null; displayName: string; friendCode: string | null; isGuest: boolean; emailVerified?: boolean };

const auth = { token: "tok" as string | null, user: { id: "u1", email: "a@b.com", displayName: "Rae", friendCode: "ABC123", isGuest: false } as TestUser | null };
const socketEmit = vi.fn();

vi.mock("../../contexts/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../../contexts/AuthContext")>("../../contexts/AuthContext");
  return { ...actual, useAuth: () => auth };
});
vi.mock("../../socket", () => ({ default: { emit: (...a: unknown[]) => socketEmit(...a), on: vi.fn(), off: vi.fn() } }));

import FriendsPanel from "../../components/FriendsPanel";

// happy-dom has no Web Animations API; Material Tailwind's drawer / ripple call element.animate
(Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));

const friends = [
  { id: "f1", friend_id: "u2", display_name: "Bob", isOnline: true },
  { id: "f2", friend_id: "u3", display_name: "Cleo", isOnline: false },
];
const requests = [{ id: "r1", from_id: "u4", display_name: "Dana", created_at: "2026-01-01" }];

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
const fail = (status: number, body: unknown) => ({ ok: false, status, json: async () => body }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
let addResponse: Response;

beforeEach(() => {
  auth.token = "tok";
  socketEmit.mockReset();
  addResponse = ok({});
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/friends/requests")) return ok(requests);
    if (u.endsWith("/api/friends/add")) return addResponse;
    if (u.endsWith("/api/friends/respond")) return ok({});
    if (u.endsWith("/api/friends")) return ok(friends);
    throw new Error("unexpected fetch " + u + " " + init?.method);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const callsTo = (fragment: string) => fetchMock.mock.calls.filter(([u]) => String(u).endsWith(fragment));

describe("FriendsPanel (characterization)", () => {
  it("renders nothing visible and loads nothing while closed", () => {
    render(<FriendsPanel isOpen={false} onClose={vi.fn()} />);
    expect(screen.queryByRole("heading", { name: "Friends" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("when open shows the Friends heading, the user's own friend code and the three sections", async () => {
    render(<FriendsPanel isOpen onClose={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Friends" })).toBeInTheDocument();
    expect(screen.getByText("#ABC123")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Friends" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Requests/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Add" })).toBeInTheDocument();
  });

  it("lists friends with their online state", async () => {
    render(<FriendsPanel isOpen onClose={vi.fn()} />);
    expect(await screen.findByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("Cleo")).toBeInTheDocument();
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.getByText("Offline")).toBeInTheDocument();
  });

  it("shows pending requests in the Requests section, and Accept sends 'accepted'", async () => {
    render(<FriendsPanel isOpen onClose={vi.fn()} />);
    await screen.findByText("Bob");
    fireEvent.click(screen.getByRole("tab", { name: /Requests/ }));
    expect(await screen.findByText("Dana")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(callsTo("/api/friends/respond")).toHaveLength(1));
    expect(JSON.parse(callsTo("/api/friends/respond")[0][1].body)).toEqual({ id: "r1", status: "accepted" });
  });

  it("Decline sends 'declined'", async () => {
    render(<FriendsPanel isOpen onClose={vi.fn()} />);
    await screen.findByText("Bob");
    fireEvent.click(screen.getByRole("tab", { name: /Requests/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(() => expect(callsTo("/api/friends/respond")).toHaveLength(1));
    expect(JSON.parse(callsTo("/api/friends/respond")[0][1].body)).toEqual({ id: "r1", status: "declined" });
  });

  it("the Add section sends a friend request for the typed code (leading # stripped)", async () => {
    render(<FriendsPanel isOpen onClose={vi.fn()} />);
    await screen.findByText("Bob");
    fireEvent.click(screen.getByRole("tab", { name: "Add" }));
    const input = await screen.findByLabelText(/friend code/i);
    expect(screen.getByRole("button", { name: "Send Request" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "#a1b2c3" } });
    fireEvent.click(screen.getByRole("button", { name: "Send Request" }));
    await waitFor(() => expect(callsTo("/api/friends/add")).toHaveLength(1));
    expect(JSON.parse(callsTo("/api/friends/add")[0][1].body)).toEqual({ friendCode: "A1B2C3" });
    expect(await screen.findByText("Friend request sent!")).toBeInTheDocument();
  });

  it("shows the server's message when adding a friend fails", async () => {
    addResponse = fail(404, { error: "No user with that code" });
    render(<FriendsPanel isOpen onClose={vi.fn()} />);
    await screen.findByText("Bob");
    fireEvent.click(screen.getByRole("tab", { name: "Add" }));
    fireEvent.change(await screen.findByLabelText(/friend code/i), { target: { value: "ZZZ" } });
    fireEvent.click(screen.getByRole("button", { name: "Send Request" }));
    expect(await screen.findByText("No user with that code")).toBeInTheDocument();
  });

  it("with a room id, each friend has an Invite button that emits send-game-invite and reports it", async () => {
    const onInviteSent = vi.fn();
    render(<FriendsPanel isOpen onClose={vi.fn()} roomId="ROOM1" onInviteSent={onInviteSent} />);
    await screen.findByText("Bob");
    fireEvent.click(screen.getAllByRole("button", { name: "Invite" })[0]);
    await waitFor(() => expect(socketEmit).toHaveBeenCalledWith("send-game-invite", { roomId: "ROOM1", toUserId: "u2" }));
    expect(onInviteSent).toHaveBeenCalledWith("u2", "Bob");
  });

  it("without a room id there are no Invite buttons", async () => {
    render(<FriendsPanel isOpen onClose={vi.fn()} />);
    await screen.findByText("Bob");
    expect(screen.queryByRole("button", { name: "Invite" })).not.toBeInTheDocument();
  });

  it("the Close button calls onClose", async () => {
    const onClose = vi.fn();
    render(<FriendsPanel isOpen onClose={onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
