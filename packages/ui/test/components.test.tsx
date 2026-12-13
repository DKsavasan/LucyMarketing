// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BudgetBar, Button, ChoiceCards, DataTable, Dialog, EditableText, Field, frameWordSize, FrameWords, Input, Lineup, LINEUP_ORDER, MoneyInput, PlatformFrame, RangeSlider, Segmented, sentenceType, SidebarShell, StatusMark, Switch, Timeline, type BudgetSegment, type Column } from "../src/index.ts";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
afterEach(cleanup);

describe("Button", () => {
  it("ignores clicks while loading and says so", async () => {
    const onClick = vi.fn();
    render(<Button loading loadingLabel="Publishing" onClick={onClick}>Publish</Button>);
    const button = screen.getByRole("button");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toContain("Publishing");
  });
  it("doesn't submit a form while loading", async () => {
    const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    render(<form onSubmit={onSubmit}><Button type="submit" loading>Send</Button></form>);
    await userEvent.click(screen.getByRole("button"));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("PlatformFrame", () => {
  it("lets presses through what it lays over the ad, on every platform", () => {
    for (const platform of ["meta", "tiktok", "snapchat", "reddit", "x"] as const) {
      render(<PlatformFrame platform={platform} brandName="Thistle" overlay={<i data-testid={platform} />}><button type="button">Next card</button></PlatformFrame>);
      expect(screen.getByTestId(platform).parentElement!.className).toContain("pointer-events-none");
    }
  });
});

describe("Button as a link", () => {
  it("keeps its icon and its click handler", async () => {
    const onClick = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    render(<Button asChild variant="primary" icon={<i data-testid="icon" />} onClick={onClick}><a href="/new">New campaign</a></Button>);
    const link = screen.getByRole("link", { name: "New campaign" });
    expect(link.contains(screen.getByTestId("icon"))).toBe(true);
    await userEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("Field", () => {
  it("ties the label and the error to the input", () => {
    render(<Field label="Website" error="We couldn't open this page."><Input /></Field>);
    const input = screen.getByLabelText("Website");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toContain("couldn't open");
  });
});

describe("MoneyInput", () => {
  function Harness({ onValue }: { onValue: (v: number | null) => void }) {
    const [v, setV] = useState<number | null>(60);
    return <MoneyInput aria-label="Budget" currency="USD" min={5} value={v} onChange={(n) => { setV(n); onValue(n); }} />;
  }
  it("reads typed money, steps with arrows and respects the minimum on blur", async () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const input = screen.getByLabelText("Budget");
    await userEvent.clear(input);
    await userEvent.type(input, "1,250.5");
    expect(onValue).toHaveBeenLastCalledWith(1250.5);
    await userEvent.keyboard("{ArrowUp}");
    expect(onValue).toHaveBeenLastCalledWith(1251.5);
    await userEvent.clear(input);
    await userEvent.type(input, "2");
    await userEvent.tab();
    expect(onValue).toHaveBeenLastCalledWith(5);
    expect((input as HTMLInputElement).value).toBe("5");
  });
});

describe("EditableText", () => {
  it("saves on Enter and offers Undo", async () => {
    const onSave = vi.fn();
    render(<EditableText label="Headline" value="Old" onSave={onSave} />);
    const field = screen.getByLabelText("Headline");
    await userEvent.clear(field);
    await userEvent.type(field, "New{Enter}");
    expect(onSave).toHaveBeenCalledWith("New");
    await userEvent.click(await screen.findByRole("button", { name: /undo/i }));
    expect(onSave).toHaveBeenLastCalledWith("Old");
  });
  it("puts the text back on Escape and when a save fails", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("Your connection dropped."));
    render(<EditableText label="Headline" value="Old" onSave={onSave} />);
    const field = screen.getByLabelText("Headline") as HTMLTextAreaElement;
    await userEvent.type(field, " more{Escape}");
    expect(field.value).toBe("Old");
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.type(field, " more{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Your connection dropped.");
    expect(field.value).toBe("Old");
  });
});

describe("ChoiceCards", () => {
  it("is a radio group for one answer and checkboxes for several", async () => {
    const one = vi.fn();
    const many = vi.fn();
    const options = [{ value: "a", title: "First" }, { value: "b", title: "Second" }];
    render(<><ChoiceCards aria-label="One" options={options} value="a" onChange={one} /><ChoiceCards multiple aria-label="Many" options={options} value={["a"]} onChange={many} /></>);
    await userEvent.click(within(screen.getByRole("radiogroup")).getByRole("radio", { name: /second/i }));
    expect(one).toHaveBeenCalledWith("b");
    await userEvent.click(within(screen.getByRole("group")).getByRole("checkbox", { name: /second/i }));
    expect(many).toHaveBeenCalledWith(["a", "b"]);
  });
});

describe("DataTable", () => {
  interface R { id: string; name: string; cost: number | null }
  const rows: R[] = [{ id: "1", name: "Meta", cost: 6 }, { id: "2", name: "X", cost: null }, { id: "3", name: "TikTok", cost: 4 }];
  const columns: Column<R>[] = [{ key: "name", header: "Platform", value: (r) => r.name }, { key: "cost", header: "Cost", value: (r) => r.cost }, { key: "extra", header: "Extra", value: (r) => r.id }];
  const order = () => screen.getAllByRole("row").slice(1).map((r) => r.firstElementChild!.textContent);

  it("sorts both ways and keeps empty values last", async () => {
    render(<DataTable label="Platforms" columns={columns} rows={rows} rowKey={(r) => r.id} />);
    const cost = screen.getByRole("button", { name: "Cost" });
    await userEvent.click(cost);
    expect(order()).toEqual(["Meta", "TikTok", "X"]);
    expect(screen.getByRole("columnheader", { name: "Cost" }).getAttribute("aria-sort")).toBe("descending");
    await userEvent.click(cost);
    expect(order()).toEqual(["TikTok", "Meta", "X"]);
  });
  it("opens a row by mouse anywhere and by keyboard from the first cell, once each", async () => {
    const onRowClick = vi.fn();
    render(<DataTable label="Platforms" columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={onRowClick} />);
    await userEvent.click(screen.getByText("6"));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    screen.getByRole("button", { name: "TikTok" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledTimes(2);
    expect(onRowClick).toHaveBeenLastCalledWith(rows[2]);
  });
  it("hides and shows columns", async () => {
    render(<DataTable label="Platforms" columns={columns} rows={rows} rowKey={(r) => r.id} columnPicker defaultHiddenColumns={["extra"]} />);
    expect(screen.queryByRole("columnheader", { name: "Extra" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Extra" }));
    expect(screen.getByRole("columnheader", { name: "Extra", hidden: true })).toBeTruthy();
  });
});

describe("BudgetBar", () => {
  const start: BudgetSegment[] = [{ id: "a", label: "TikTok", amount: 24, min: 20 }, { id: "b", label: "Meta", amount: 19, min: 5 }, { id: "c", label: "X", amount: 3, min: 1 }];
  function Harness({ onValue }: { onValue: (s: BudgetSegment[]) => void }) {
    const [s, setS] = useState(start);
    return <BudgetBar label="Budget" currency="USD" segments={s} onChange={(n) => { setS(n); onValue(n); }} />;
  }
  it("moves money with the keyboard, keeps the total and each minimum", () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const [first] = screen.getAllByRole("slider");
    fireEvent.keyDown(first!, { key: "ArrowRight" });
    expect(onValue.mock.lastCall![0].map((s: BudgetSegment) => s.amount)).toEqual([25, 18, 3]);
    fireEvent.keyDown(first!, { key: "Home" });
    expect(onValue.mock.lastCall![0].map((s: BudgetSegment) => s.amount)).toEqual([20, 23, 3]);
    fireEvent.keyDown(first!, { key: "End" });
    expect(onValue.mock.lastCall![0].map((s: BudgetSegment) => s.amount)).toEqual([38, 5, 3]);
  });
  it("has no handles when it is read-only", () => {
    render(<BudgetBar label="Budget" currency="USD" segments={start} />);
    expect(screen.queryAllByRole("slider")).toHaveLength(0);
  });
});

describe("names and states for screen readers", () => {
  it("covers status, steps, switches, sliders and the lineup", () => {
    render(
      <>
        <StatusMark status="in_review" />
        <Timeline rows={[{ platform: "meta", status: "in_review", steps: [{ label: "Created", state: "done" }, { label: "In review", state: "active" }] }]} />
        <Switch checked label="Autopilot" onChange={() => {}} />
        <RangeSlider aria-label="Ages" min={18} max={65} value={[25, 40]} onChange={() => {}} />
        <Lineup mode="loading" label="Making your ads" />
        <Segmented aria-label="Period" value="d" onChange={() => {}} options={[{ value: "d", label: "Day" }, { value: "h", label: "Hour" }]} />
      </>,
    );
    expect(screen.getAllByText("In review").length).toBeGreaterThan(1);
    expect(screen.getByText(", in progress")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Autopilot" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("slider", { name: "Ages, lowest" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Making your ads" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Day" }).getAttribute("aria-checked")).toBe("true");
  });
  it("names a dialog by its title and starts at the marked field", async () => {
    render(<Dialog open title="Add a group" onOpenChange={() => {}}><input data-autofocus aria-label="Name" /></Dialog>);
    expect(screen.getByRole("dialog", { name: "Add a group" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });
  it("marks the current page, including pages below it", () => {
    render(<SidebarShell brand="M" currentPath="/campaigns/12/review" sections={[{ items: [{ href: "/campaigns", label: "Campaigns", icon: null }, { href: "/camp", label: "Camp", icon: null }] }]}>Page</SidebarShell>);
    expect(screen.getByRole("link", { name: "Campaigns" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Camp" }).getAttribute("aria-current")).toBeNull();
  });
});

describe("sentenceType", () => {
  it("steps down at 40 and 80 characters, counted without outer spaces", () => {
    expect(sentenceType(" " + "a".repeat(40) + " ")).toBe("type-display");
    expect(sentenceType("a".repeat(41))).toBe("type-verdict");
    expect(sentenceType("a".repeat(80))).toBe("type-verdict");
    expect(sentenceType("a".repeat(81))).toContain("text-[clamp(22px,2.5vw,34px)]");
    expect(sentenceType(null)).toBe("type-display");
  });
});

describe("Lineup, line and dim", () => {
  const strip = (root: HTMLElement) => root.querySelector<HTMLElement>("[style*='--share']");
  it("adds nothing to a frame that doesn't ask for them", () => {
    const { container } = render(<Lineup frames={[{ aspect: "1:1", state: "working", progress: 0.4 }]} />);
    expect(strip(container)).toBeNull();
    expect(container.innerHTML).not.toContain("opacity-45");
    expect(container.textContent).toContain("40%");
    expect(container.querySelector("[data-baseline]")).not.toBeNull();
  });
  it("keeps the line between 0 and 1 and shows it instead of the percent", () => {
    const { container, rerender } = render(<Lineup frames={[{ aspect: "1:1", state: "working", progress: 0.4, line: { share: 1.7, color: "red" } }]} />);
    expect(strip(container)!.style.getPropertyValue("--share")).toBe("100%");
    expect(strip(container)!.style.background).toBe("red");
    expect(container.textContent).not.toContain("%");
    rerender(<Lineup frames={[{ aspect: "1:1", line: { share: -1 } }]} />);
    expect(strip(container)!.style.getPropertyValue("--share")).toBe("0%");
  });
  it("keeps the same picture when a frame goes from dim to live", () => {
    const frame = { id: "a", aspect: "1:1" as const, src: "/a.png", alt: "Ad" };
    const { container, rerender } = render(<Lineup frames={[{ ...frame, dim: true }]} />);
    const picture = screen.getByAltText("Ad");
    expect(container.innerHTML).toContain("opacity-45");
    rerender(<Lineup frames={[{ ...frame, dim: false, line: { share: 1 } }]} />);
    expect(screen.getByAltText("Ad")).toBe(picture);
    expect(container.innerHTML).not.toContain("opacity-45");
  });
});

describe("FrameWords", () => {
  it("sets each shape at its own letter width", () => {
    const { container } = render(<>{LINEUP_ORDER.map((a) => <FrameWords key={a} aspect={a}>Gone by noon</FrameWords>)}</>);
    expect([...container.querySelectorAll<HTMLElement>("[style*='font-stretch']")].map((e) => e.style.fontStretch)).toEqual(["80%", "90%", "100%", "125%", "118%"]);
  });
  it("gets smaller as the words get longer, and never vanishes", () => {
    for (const a of LINEUP_ORDER) {
      const sizes = ["Gone", "Gone by noon every day", "Gone by noon every day ".repeat(5), "Gone by noon every day ".repeat(60), ""].map((t) => frameWordSize(t, a));
      expect(sizes[0]).toBeGreaterThanOrEqual(sizes[1]!);
      expect(sizes[1]).toBeGreaterThan(sizes[2]!);
      expect(Math.min(...sizes)).toBeGreaterThan(0);
    }
  });
});

describe("BudgetBar, large", () => {
  it("moves money the same way as the others", () => {
    const onCommit = vi.fn();
    render(<BudgetBar size="lg" label="Budget" currency="USD" step={10} segments={[{ id: "a", label: "A", amount: 100 }, { id: "b", label: "B", amount: 60 }]} onChange={() => {}} onCommit={onCommit} />);
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
    expect(onCommit.mock.calls[0]![0].map((s: BudgetSegment) => s.amount)).toEqual([110, 50]);
  });
});
