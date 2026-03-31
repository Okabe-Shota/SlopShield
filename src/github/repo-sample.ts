const ENTRY_SEARCH_TERMS = ["index", "main", "app", "lib"] as const;
const MAX_SAMPLE_LENGTH = 2000;

export async function getRepoCodeSample(
	octokit: any,
	owner: string,
	repo: string,
): Promise<string | null> {
	try {
		const repoResponse = await octokit.rest.repos.get({ owner, repo });
		const language: string | null = repoResponse.data.language;

		const extension = languageToExtension(language);

		for (const term of ENTRY_SEARCH_TERMS) {
			try {
				const query = extension
					? `${term} extension:${extension} repo:${owner}/${repo}`
					: `${term} repo:${owner}/${repo}`;

				const searchResult = await octokit.rest.search.code({
					q: query,
					per_page: 1,
				});

				if (searchResult.data.items.length === 0) continue;

				const item = searchResult.data.items[0];
				const contentResponse = await octokit.rest.repos.getContent({
					owner,
					repo,
					path: item.path,
				});

				const data = contentResponse.data;
				if ("content" in data && typeof data.content === "string") {
					const decoded = atob(data.content.replace(/\n/g, ""));
					return decoded.slice(0, MAX_SAMPLE_LENGTH);
				}
			} catch {
				continue;
			}
		}

		return null;
	} catch {
		return null;
	}
}

function languageToExtension(language: string | null): string | null {
	if (!language) return null;

	const map: Record<string, string> = {
		TypeScript: "ts",
		JavaScript: "js",
		Python: "py",
		Java: "java",
		Go: "go",
		Rust: "rs",
		Ruby: "rb",
		PHP: "php",
		"C#": "cs",
		"C++": "cpp",
		C: "c",
		Swift: "swift",
		Kotlin: "kt",
		Dart: "dart",
	};

	return map[language] ?? null;
}
