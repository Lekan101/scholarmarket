import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { axe } from "jest-axe";
import BottomSheet from "../BottomSheet";
import MobileDrawer from "../MobileDrawer";
import MobileBottomNav from "../MobileBottomNav";
vi.mock("next/navigation", () => ({ usePathname: () => "/collections" }));
vi.mock("next/link", () => ({ default: ({ children, ...props }) => <a {...props} onClick={(event) => { event.preventDefault(); props.onClick?.(event); }}>{children}</a> }));
let close;
beforeEach(() => { close = vi.fn(); });
describe("mobile navigation and sheets", () => {
  it("marks the current bottom destination and exposes all five routes", () => {
    render(<MobileBottomNav />);
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(screen.getByRole("link", { name: "Saved" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "My Learning" })).toHaveAttribute("href", "/dashboard/purchases");
  });
  it("provides an accessible modal with scrolling locked", async () => {
    render(<BottomSheet isOpen title="Filters" onClose={close}><button>Apply</button></BottomSheet>);
    expect(document.body.style.overflow).toBe("hidden");
    expect(await axe(screen.getByRole("dialog"))).toHaveNoViolations();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });
  it("dismisses a downward handle swipe while preserving content scroll gestures", () => {
    render(<BottomSheet isOpen title="Filters" onClose={close}><button>Apply</button></BottomSheet>);
    const handle = screen.getByLabelText("Swipe down to close dialog");
    fireEvent.touchStart(handle, { touches: [{ clientX: 100, clientY: 0 }] });
    fireEvent.touchEnd(handle, { changedTouches: [{ clientX: 105, clientY: 100 }] });
    expect(close).toHaveBeenCalledOnce();
    fireEvent.touchStart(screen.getByText("Apply"), { touches: [{ clientX: 100, clientY: 0 }] });
    fireEvent.touchEnd(screen.getByText("Apply"), { changedTouches: [{ clientX: 105, clientY: 100 }] });
    expect(close).toHaveBeenCalledOnce();
  });
  it("closes the drawer when following a quick link", () => {
    render(<MobileDrawer isOpen onClose={close} address="GBUYER" networkName="Testnet" onDisconnect={vi.fn()} />);
    fireEvent.click(screen.getByRole("link", { name: "My Learning" }));
    expect(close).toHaveBeenCalledOnce();
  });
  it("dismisses the drawer with a leftward swipe", () => {
    render(<MobileDrawer isOpen onClose={close} onDisconnect={vi.fn()} />);
    const handle = screen.getByLabelText("Swipe left to close navigation");
    fireEvent.touchStart(handle, { touches: [{ clientX: 200, clientY: 20 }] });
    fireEvent.touchEnd(handle, { changedTouches: [{ clientX: 80, clientY: 25 }] });
    expect(close).toHaveBeenCalledOnce();
  });
  it("only dismisses the top dialog when sheets are nested", () => {
    const childClose = vi.fn();
    render(<><BottomSheet isOpen title="Checkout" onClose={close}><button>Pay</button></BottomSheet><BottomSheet isOpen title="Connect wallet" onClose={childClose}><button>Connect</button></BottomSheet></>);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(childClose).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
  });
  it("restores focus and body scrolling after closing", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const { unmount } = render(<BottomSheet isOpen title="Filters" onClose={close}><button>Apply</button></BottomSheet>);
    unmount();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).not.toBe("hidden");
    trigger.remove();
  });
});
