import { BodySyntaxError, jsonTemplate, formatJson } from "../../lib/jsonBody";
import { VariableField, VariableText } from "./Variables";
import { JsonEditor } from "./JsonEditor";
import { useState, useEffect } from "react";
import { Plus, Upload, X } from "lucide-react";
import type { Draft, Pair, Uploads } from "../../lib/client";
import { Btn } from "./shared";

const input =
  "min-w-0 w-full rounded-lg border border-zinc-200 bg-white px-2 py-2 dark:border-zinc-700 dark:bg-zinc-900";
const action =
  "inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400";
function Picker({
  file,
  setFile,
  imageOnly = false,
}: {
  file?: File;
  setFile: (file?: File) => void;
  imageOnly?: boolean;
}) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file?.type.startsWith("image/")) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function choose(f?: File) {
    if (f && (!imageOnly || f.type.startsWith("image/"))) setFile(f);
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <label
        className="flex min-h-12 sm:min-h-0 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-zinc-400 px-3 py-2 text-xs hover:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          choose(e.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          className="sr-only"
          aria-label={imageOnly ? "Choose image" : "Choose file"}
          accept={imageOnly ? "image/*" : undefined}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {preview ? (
          <img
            className="h-12 w-12 rounded object-cover"
            src={preview}
            alt="Image preview"
          />
        ) : (
          <Upload className="shrink-0" size={15} />
        )}
        <span className="truncate">
          {file
            ? file.name + " · " + Math.ceil(file.size / 1024) + " KB"
            : imageOnly
              ? "Choose or drop an image"
              : "Choose or drop a file"}
        </span>
      </label>
      {file && (
        <button className={action} onClick={() => setFile(undefined)}>
          Clear
        </button>
      )}
    </div>
  );
}

type RowsProps = {
  rows: Pair[];
  label: string;
  update: (rows: Pair[]) => void;
  files?: Uploads;
  setFiles?: (files: Uploads) => void;
};
export function Rows({ rows, label, update, files, setFiles }: RowsProps) {
  function remove(i: number) {
    if (files && setFiles) {
      const next = { ...files };
      for (let j = i; j < rows.length; j++) next[j] = files[j + 1];
      setFiles(next);
    }
    update(rows.filter((_, j) => j !== i));
  }
  return (
    <div className="space-y-2">
      <div className="hidden sm:grid grid-cols-2 gap-2 rounded-lg bg-zinc-100 px-3 py-2 text-xs font-semibold dark:bg-zinc-800">
        <span>Key</span>
        <span>Value</span>
      </div>
      {rows.map((row, i) => {
        const patch = (change: Partial<Pair>) =>
          update(rows.map((v, j) => (j === i ? { ...v, ...change } : v)));
        return (
          <div
            key={i}
            className={
              "field-row flex items-center gap-2" +
              (files ? " file-fields" : "")
            }
          >
            <input
              type="checkbox"
              className="accent-dw-burgundy"
              aria-label={"Enable " + label}
              checked={!row.disabled}
              onChange={(e) => patch({ disabled: !e.target.checked })}
            />
            <div className="field-pair grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
              <div className="flex min-w-0 gap-1">
                <VariableField
                  label={label + " key"}
                  placeholder="Key"
                  value={row.key}
                  change={(v) => patch({ key: v })}
                />
                {files && (
                  <select
                    className={input + " max-w-[5.3rem] shrink-0"}
                    aria-label="Field type"
                    value={row.type || "text"}
                    onChange={(e) => patch({ type: e.target.value })}
                  >
                    <option value="text">Text</option>
                    <option value="file">File</option>
                  </select>
                )}
              </div>
              {files && setFiles && row.type === "file" ? (
                <Picker
                  file={files[i]}
                  setFile={(f) => setFiles({ ...files, [i]: f })}
                />
              ) : (
                <div className="min-w-0">
                  <VariableField
                    label={label + " value"}
                    placeholder="Value"
                    value={row.value}
                    change={(v) => patch({ value: v })}
                  />
                  {row.value.length > 24 &&
                    /\{\{[^{}]+\}\}/.test(row.value) && (
                      <div className="field-shortcuts mt-1 flex flex-wrap gap-2 md:hidden">
                        <VariableText
                          text={row.value}
                          shortcuts
                          replace={(value) => patch({ value })}
                        />
                      </div>
                    )}
                </div>
              )}
            </div>
            <button aria-label={"Remove " + label} onClick={() => remove(i)}>
              <X size={16} />
            </button>
          </div>
        );
      })}
      <Btn
        variant="ghost"
        onClick={() => update([...rows, { key: "", value: "" }])}
      >
        <Plus size={15} />
        Add {label}
      </Btn>
      {files && (
        <button
          className={action + " ml-3"}
          onClick={() =>
            update([...rows, { key: "", value: "", type: "file" }])
          }
        >
          <Upload size={14} />
          Add file
        </button>
      )}
    </div>
  );
}

export function BodyEditor({
  draft,
  change,
  files,
  setFiles,
  switchMode,
  notify,
}: {
  draft: Draft;
  change: (v: Partial<Draft>) => void;
  files: Uploads;
  setFiles: (v: Uploads) => void;
  switchMode: (mode: Draft["mode"]) => void;
  notify: (message: string) => void;
}) {
  const { mode, body } = draft;
  let hint = "",
    invalid = false,
    comments = false;
  if (mode === "raw" && body.trim()) {
    try {
      const result = jsonTemplate(body);
      comments = result.comments;
      hint =
        comments || result.trailing
          ? "Comments and trailing commas are omitted on send."
          : "Valid JSON template";
    } catch (error) {
      invalid = true;
      hint = error instanceof BodySyntaxError ? error.message : "Invalid JSON.";
    }
  }
  function format(image = false) {
    try {
      const next = formatJson(body, image);
      if (
        comments &&
        !window.confirm(
          "Formatting removes comments from the editor. Continue?",
        )
      )
        return false;
      if (
        image &&
        /"image"\s*:/.test(body) &&
        !window.confirm("Replace the image field with the selected image?")
      )
        return false;
      change({ body: next });
      notify("");
      return true;
    } catch (error) {
      notify(
        error instanceof BodySyntaxError
          ? error.message
          : "Check the JSON syntax before formatting.",
      );
      return false;
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Body format"
          className={input + " max-w-48"}
          value={mode}
          onChange={(e) => switchMode(e.target.value as Draft["mode"])}
        >
          <option value="raw">Raw JSON</option>
          <option value="formdata">Form data</option>
          <option value="urlencoded">URL encoded</option>
          <option value="binary">Binary</option>
        </select>
        {mode === "raw" && (
          <button className={action} onClick={() => format()}>
            Format JSON
          </button>
        )}
        {["GET", "HEAD"].includes(draft.method) && (
          <span className="text-xs text-amber-600">
            {draft.method} sends no body.
          </span>
        )}
      </div>
      {mode === "raw" ? (
        <>
          <JsonEditor value={body} onChange={(body) => change({ body })} />
          {hint && (
            <p
              className={
                invalid
                  ? "text-xs text-red-600 dark:text-red-400"
                  : "text-xs text-zinc-500 dark:text-zinc-400"
              }
            >
              {hint}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold">Base64 image</span>
            <Picker
              imageOnly
              file={files.image}
              setFile={(f) => {
                if (!f || body.includes("{{image_base64}}") || format(true))
                  setFiles({ ...files, image: f });
              }}
            />
          </div>
        </>
      ) : mode === "binary" ? (
        <Picker
          file={files.binary}
          setFile={(f) => setFiles({ ...files, binary: f })}
        />
      ) : (
        <Rows
          label="field"
          rows={JSON.parse(body || "[]")}
          update={(rows) => change({ body: JSON.stringify(rows) })}
          files={mode === "formdata" ? files : undefined}
          setFiles={setFiles}
        />
      )}
    </>
  );
}

export function readImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
