import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { openUrl } from "@tauri-apps/plugin-opener";
import { inTauri } from "@/lib/agy";

const auto = <T extends keyof React.JSX.IntrinsicElements>(Tag: T) =>
  function AutoDir(props: any) {
    const { node: _node, ...rest } = props;
    const El = Tag as any;
    return <El dir="auto" {...rest} />;
  };

const components: Components = {
  p: auto("p"),
  li: auto("li"),
  h1: auto("h1"),
  h2: auto("h2"),
  h3: auto("h3"),
  h4: auto("h4"),
  blockquote: auto("blockquote"),
  td: auto("td"),
  th: auto("th"),
  a: ({ node: _node, href, onClick, ...props }) => (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => {
        onClick?.(e);
        if (inTauri && href && /^https?:\/\//i.test(href)) {
          e.preventDefault();
          void openUrl(href);
        }
      }}
    />
  ),
};

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {text}
    </ReactMarkdown>
  );
});
