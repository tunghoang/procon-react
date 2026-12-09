import { Alert, Box, Container, Link, Typography } from "@mui/material";
import { Fragment, useContext, useEffect, useState } from "react";
import { useIntl } from "react-intl";
import Context from "../context";
import { parseInline, parseMarkdown, safeHref } from "../utils/mini-markdown";

/**
 * /tutorials: the contestants' guide (network, DNS, certificate, time, API).
 * Public on purpose: teams need it BEFORE they can reach or sign in to the site.
 * The text lives in public/tutorials.<lang>.md so it can be edited without
 * touching code, and is also downloadable as-is at /tutorials.vi.md.
 */
const Inline = ({ text }) =>
	parseInline(text).map((tok, i) => {
		if (tok.t === "code")
			return (
				<Box
					key={i}
					component="code"
					sx={{ px: 0.5, borderRadius: 0.5, bgcolor: "action.hover", fontSize: "0.9em", wordBreak: "break-all" }}>
					{tok.text}
				</Box>
			);
		if (tok.t === "b") return <strong key={i}>{tok.text}</strong>;
		if (tok.t === "a") {
			const href = safeHref(tok.href);
			return href ? (
				<Link key={i} href={href}>
					{tok.text}
				</Link>
			) : (
				<Fragment key={i}>{tok.text}</Fragment>
			);
		}
		return <Fragment key={i}>{tok.text}</Fragment>;
	});

const List = ({ list }) => (
	<Box component={list.type} sx={{ my: 1, pl: 3, "& li": { mb: 0.5 } }}>
		{list.items.map((item, i) => (
			<li key={i}>
				<Typography component="span" variant="body1">
					<Inline text={item.text} />
				</Typography>
				{item.sub && <List list={item.sub} />}
			</li>
		))}
	</Box>
);

const Block = ({ block }) => {
	switch (block.type) {
		case "h":
			return (
				<Typography
					variant={block.level === 1 ? "h4" : block.level === 2 ? "h5" : "h6"}
					sx={{ mt: block.level === 1 ? 0 : 3, mb: 1 }}>
					<Inline text={block.text} />
				</Typography>
			);
		case "ul":
		case "ol":
			return <List list={block} />;
		case "quote":
			return (
				<Alert severity="warning" sx={{ my: 1.5 }}>
					<Inline text={block.text} />
				</Alert>
			);
		case "code":
			return (
				<Box
					component="pre"
					sx={{ my: 1, p: 1.5, borderRadius: 1, bgcolor: "grey.900", color: "grey.100", overflowX: "auto", fontSize: 13 }}>
					<code>{block.text}</code>
				</Box>
			);
		default:
			return (
				<Typography variant="body1" sx={{ my: 1 }}>
					<Inline text={block.text} />
				</Typography>
			);
	}
};

const Tutorials = () => {
	const { locale } = useContext(Context);
	const { formatMessage: tr } = useIntl();
	const lang = String(locale || "vi").toLowerCase().startsWith("en") ? "en" : "vi";
	const [blocks, setBlocks] = useState(null);
	const [error, setError] = useState(false);

	useEffect(() => {
		let cancelled = false;
		setError(false);
		fetch(`/tutorials.${lang}.md`, { cache: "no-cache" })
			.then((res) => {
				if (!res.ok) throw new Error(String(res.status));
				return res.text();
			})
			.then((text) => !cancelled && setBlocks(parseMarkdown(text)))
			.catch(() => !cancelled && setError(true));
		return () => {
			cancelled = true;
		};
	}, [lang]);

	return (
		<Box component="main" sx={{ py: 4 }}>
			<Container maxWidth="md">
				{error && <Alert severity="error">{tr({ id: "tutorials.loadError" })}</Alert>}
				{blocks?.map((block, i) => (
					<Block key={i} block={block} />
				))}
				<Typography variant="body2" sx={{ mt: 4 }}>
					<Link href="/">{tr({ id: "tutorials.back" })}</Link>
				</Typography>
			</Container>
		</Box>
	);
};

export default Tutorials;
