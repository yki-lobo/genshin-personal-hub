"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client/api-client";
import type { CatalogItemOption } from "@/lib/client/types";
import { GameIcon } from "./GameIcon";

interface CatalogPickerProps {
  type: "characters" | "weapons" | "artifacts" | "materials";
  value: string | null;
  placeholder?: string;
  onSelect: (item: CatalogItemOption) => void;
}

export function CatalogPicker({
  type,
  value,
  placeholder = "Buscar no catálogo PT-BR / EN...",
  onSelect,
}: CatalogPickerProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<CatalogItemOption[]>([]);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ items: CatalogItemOption[] }>(
          `/api/catalog/search?type=${type}&q=${encodeURIComponent(query)}&limit=15`
        );
        setOptions(res.items);
      } catch {
        setOptions([]);
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(handle);
  }, [type, query, open]);

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder={value ? `Selecionado: ${value} (buscar outro...)` : placeholder}
          className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
        />
        {open && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-400 hover:bg-slate-800"
          >
            Fechar
          </button>
        )}
      </div>

      {open && (
        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-slate-700 bg-slate-900 shadow-xl">
          {loading ? (
            <div className="px-3 py-2 text-xs text-slate-400">Buscando...</div>
          ) : options.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-400">
              Nenhum resultado encontrado.
            </div>
          ) : (
            options.map((opt) => (
              <button
                key={opt.goodKey}
                type="button"
                onClick={() => {
                  onSelect(opt);
                  setQuery(opt.namePt);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2.5 border-b border-slate-800 px-3 py-2 text-left text-sm hover:bg-slate-800"
              >
                <GameIcon src={opt.iconUrl} alt={opt.namePt} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-100">
                    {opt.namePt}{" "}
                    <span className="text-xs font-normal text-slate-400">
                      ({opt.goodKey})
                    </span>
                  </div>
                  <div className="truncate text-xs text-slate-400">
                    {opt.subtitle}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
