import type { NoteFrontmatter } from "#lib/types.ts";
import type { PageLoad } from "./$types";
import type { Component, SvelteComponent } from "svelte";
import { error } from "@sveltejs/kit";

type NoteModule = { default: Component<SvelteComponent>; metadata: NoteFrontmatter };

const modules = import.meta.glob<NoteModule>("/content/notes/*/index.md");

export const load: PageLoad = async ({ params, data }) => {
  const path = `/content/notes/${params.slug}/index.md`;
  const loadModule = modules[path];
  if (!loadModule) throw error(404, `Note not found: ${params.slug}`);
  const { default: component, metadata } = await loadModule();

  return { ...data, component, metadata };
};

export const entries = () => {
  const mods = import.meta.glob("/content/notes/*/index.md");
  return Object.keys(mods).map((path) => {
    const slug = path.split("/")[3];
    return { slug };
  });
};
