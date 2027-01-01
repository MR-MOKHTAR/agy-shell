import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { PromptsTab } from "@/components/settings/PromptsTab";
import { useApp } from "@/lib/store";
import { DEFAULT_TASKS, isBuiltinModified, type TaskPreset } from "@/lib/tasks";
import { renderUi } from "@/test/render";

const transcribe = DEFAULT_TASKS[0];
const mine: TaskPreset = { ...transcribe, id: "custom-mine", name: "My task", builtin: false };

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const showBuiltin = () => fireEvent.click(button("Built-in tasks"));
const stored = (id: string) => useApp.getState().tasks.find((t) => t.id === id);

function setTasks(tasks: TaskPreset[], editingTaskId: string | null = null) {
  useApp.setState({ tasks, editingTaskId, settingsOpen: true, settingsTab: "prompts" });
}

describe("task settings", () => {
  beforeEach(() => setTasks(DEFAULT_TASKS.map((t) => ({ ...t }))));

  it("keeps built-in tasks and their prompts out of sight until asked for", () => {
    renderUi(<PromptsTab />);
    expect(screen.getByText("You haven't made a task yet")).toBeTruthy();
    expect(screen.queryByText("Transcribe audio")).toBeNull();
    expect(screen.queryByLabelText("Prompt")).toBeNull();

    showBuiltin();
    expect(screen.getByText("Transcribe audio")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Edit / })).toHaveLength(DEFAULT_TASKS.length);
    expect(screen.queryByLabelText("Prompt")).toBeNull();
    expect(button("Restore all").disabled).toBe(true);
  });

  it("edits a built-in task from its button and restores its default", async () => {
    renderUi(<PromptsTab />);
    showBuiltin();
    fireEvent.click(screen.getAllByRole("button", { name: /^Edit / })[0]);
    expect(button("Restore default").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Prompt"), { target: { value: "My own prompt" } });
    fireEvent.click(button("Save changes"));
    expect(stored(transcribe.id)?.prompt).toBe("My own prompt");

    fireEvent.click(button("Restore default"));
    expect(stored(transcribe.id)?.prompt).toBe("My own prompt");
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    await waitFor(() => expect(stored(transcribe.id)?.prompt).toBe(transcribe.prompt));
    expect((screen.getByLabelText("Prompt") as HTMLTextAreaElement).value).toBe(transcribe.prompt);
  });

  it("restores every built-in task at once and leaves the user's own alone", async () => {
    setTasks([...DEFAULT_TASKS.map((t) => ({ ...t, prompt: "Changed" })), { ...mine, prompt: "Mine" }]);
    renderUi(<PromptsTab />);
    showBuiltin();
    expect(screen.getAllByText("Edited")).toHaveLength(DEFAULT_TASKS.length);
    fireEvent.click(button("Restore all"));
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    await waitFor(() => expect(screen.queryByText("Edited")).toBeNull());
    expect(DEFAULT_TASKS.every((d) => stored(d.id)?.prompt === d.prompt)).toBe(true);
    expect(stored(mine.id)?.prompt).toBe("Mine");
  });

  it("adds a new task only when it is saved", () => {
    renderUi(<PromptsTab />);
    fireEvent.click(button("New task"));
    expect(button("Create task").disabled).toBe(true);
    fireEvent.click(button("Cancel"));
    expect(useApp.getState().tasks).toHaveLength(DEFAULT_TASKS.length);

    fireEvent.click(button("New task"));
    fireEvent.change(screen.getByLabelText("Task name"), { target: { value: "Lesson titles" } });
    fireEvent.click(button("Create task"));
    expect(useApp.getState().tasks).toHaveLength(DEFAULT_TASKS.length + 1);
    // The same editor goes on with the saved task.
    expect(button("Save changes").disabled).toBe(true);
    fireEvent.click(button("All tasks"));
    expect(button("Edit Lesson titles")).toBeTruthy();
  });

  it("deletes one of the user's own tasks from the list after asking", async () => {
    setTasks([...DEFAULT_TASKS, mine]);
    renderUi(<PromptsTab />);
    fireEvent.click(button("Delete My task"));
    expect(stored(mine.id)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Delete task" }));
    await waitFor(() => expect(stored(mine.id)).toBeUndefined());
  });

  it("opens the task it was sent to", () => {
    setTasks([...DEFAULT_TASKS, mine], mine.id);
    renderUi(<PromptsTab />);
    expect((screen.getByLabelText("Task name") as HTMLInputElement).value).toBe("My task");
    expect(useApp.getState().editingTaskId).toBeNull();
  });
});

describe("isBuiltinModified", () => {
  it("counts an edit, but not a text an older version saved or a task of the user's own", () => {
    const correct = DEFAULT_TASKS.find((t) => t.id === "correct")!;
    expect(isBuiltinModified(correct)).toBe(false);
    expect(isBuiltinModified({ ...correct, description: "اصلاح متنی که از گفتار به نوشتار تبدیل شده است" })).toBe(false);
    expect(isBuiltinModified({ ...correct, prompt: `${correct.prompt} ` })).toBe(true);
    expect(isBuiltinModified({ ...correct, model: "other" })).toBe(true);
    expect(isBuiltinModified(mine)).toBe(false);
  });
});
