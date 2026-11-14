import { useState } from "react";
import { X } from "lucide-react";
import { useMutation, useQuery, useStatus } from "../edgepod/client";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
} from "@/components/ui/combobox";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";

const MAX_TODOS = 50;

const PRIORITY = {
  high: {
    label: "High",
    order: 0,
    badge: "bg-priority-high/10 text-priority-high border-priority-high/20",
  },
  medium: {
    label: "Medium",
    order: 1,
    badge: "bg-priority-medium/10 text-priority-medium border-priority-medium/20",
  },
  low: {
    label: "Low",
    order: 2,
    badge: "bg-priority-low/10 text-priority-low border-priority-low/20",
  },
} as const;

type Priority = keyof typeof PRIORITY;

const priorityItems = (Object.keys(PRIORITY) as Priority[]).map((value) => ({
  label: PRIORITY[value].label,
  value,
}));

function App() {
  const [selectedTodo, setSelectedTodo] = useState<string | null>(null);
  const [priority, setPriority] = useState<Priority>("medium");

  const { data: availableTodosData, isLoading: isLoadingListOfTodos } =
    useQuery("getAvailableTodoOptions");
  const availableTodos = availableTodosData ?? [];

  const { data: todosData, isLoading: isLoadingTodos } = useQuery("getTodos");
  const todos = todosData ?? [];

  const { trigger: addTodoReq } = useMutation("addTodo");
  const { trigger: markTodoCompletedReq } = useMutation("markTodoCompleted");
  const { trigger: deleteTodoReq } = useMutation("deleteTodo");

  const status = useStatus();

  const shouldBlockAddButton =
    !selectedTodo || isLoadingListOfTodos || isLoadingTodos || todos.length >= MAX_TODOS;

  const addTodo = () => {
    if (shouldBlockAddButton) return;
    addTodoReq({ title: selectedTodo, priority, isCompleted: false });
    setSelectedTodo(null);
  };

  const remaining = todos.filter((todo) => !todo.isCompleted).length;
  const sortedTodos = todos.toSorted(
    (a, b) => PRIORITY[a.priority ?? "medium"].order - PRIORITY[b.priority ?? "medium"].order,
  );

  return (
    <div className="flex min-h-screen items-start justify-center bg-background px-4 py-12 sm:py-20">
      <div className="w-full max-w-xl">
        <div className="rounded-xl border bg-card p-6 shadow-xs">
          <div className="mb-6">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Task lists ({status})
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {todos.length === 0
                ? "No tasks yet (max 50)"
                : `${remaining} remaining${todos.length > remaining ? ` of ${todos.length}/50` : ""}`}
            </p>
          </div>

          <div className="space-y-2">
            {todos.length === 0 ? (
              <div className="rounded-lg border border-dashed py-10 text-center">
                <p className="text-sm text-muted-foreground">Add your first task below.</p>
              </div>
            ) : (
              sortedTodos.map((todo) => {
                const itemPriority = PRIORITY[todo.priority ?? "medium"];
                return (
                  <div
                    key={todo.id}
                    className="group flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-accent/50"
                  >
                    <input
                      type="checkbox"
                      checked={todo.isCompleted ?? false}
                      onChange={() =>
                        markTodoCompletedReq({ id: todo.id, isCompleted: !todo.isCompleted })
                      }
                      className="h-4 w-4 shrink-0 cursor-pointer rounded border-input text-primary focus:ring-2 focus:ring-ring focus:ring-offset-2"
                    />
                    <span
                      className={`flex-1 text-sm ${
                        todo.isCompleted ? "text-muted-foreground line-through" : "text-foreground"
                      }`}
                    >
                      {todo.title}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${itemPriority.badge}`}
                    >
                      {itemPriority.label}
                    </span>
                    <button
                      onClick={() => deleteTodoReq({ id: todo.id })}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100"
                      aria-label="Delete task"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <Combobox
                items={availableTodos}
                disabled={isLoadingListOfTodos}
                value={selectedTodo}
                onValueChange={setSelectedTodo}
              >
                <ComboboxInput placeholder="Add a task..." size="lg" showTrigger={false} />
                <ComboboxPopup>
                  <ComboboxEmpty>No tasks found.</ComboboxEmpty>
                  <ComboboxList>
                    {(item) => (
                      <ComboboxItem key={item} value={item}>
                        {item}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxPopup>
              </Combobox>
            </div>
            <div className="flex gap-2">
              <Select
                items={priorityItems}
                value={priority}
                onValueChange={(val) => setPriority(val as Priority)}
              >
                <SelectTrigger size="lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {priorityItems.map(({ label, value }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
              <Button size="lg" onClick={addTodo} disabled={shouldBlockAddButton}>
                Add
              </Button>
            </div>
          </div>
        </div>
        <div className="text-xs text-stone-400 my-4 text-center">
          Since this demo is open to everyone, we've curated a fixed list of todo ideas to keep the
          content appropriate for all audiences.
        </div>
      </div>
    </div>
  );
}

export default App;
