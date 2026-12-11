import { zodResolver } from "@hookform/resolvers/zod";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { MarkdownField } from "./markdown-field";

const schema = z.object({ title: z.string(), body: z.string().max(3, "長すぎます") });
type FormInput = z.input<typeof schema>;

function Harness() {
  const { control, register, handleSubmit } = useForm<FormInput>({
    resolver: zodResolver(schema),
    defaultValues: { title: "", body: "長すぎる本文" },
  });
  return (
    <form onSubmit={handleSubmit(() => {})}>
      <input aria-label="タイトル" {...register("title")} />
      <MarkdownField control={control} name="body" label="本文" />
      <button type="submit">保存</button>
    </form>
  );
}

describe("MarkdownField", () => {
  it("送信時に唯一の誤りがエディタにあれば、エディタにフォーカスを移す", async () => {
    render(<Harness />);
    const editor = await screen.findByRole("textbox", { name: "本文" });
    screen.getByRole("textbox", { name: "タイトル" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(editor).toHaveFocus());
  });
});
