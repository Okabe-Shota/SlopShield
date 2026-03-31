export interface FeedbackCommand {
	action: "approve" | "wrong" | "dismiss" | "rerun";
	comment: string | null;
}

const VALID_ACTIONS = new Set(["approve", "wrong", "dismiss", "rerun"]);

export function parseFeedbackCommand(body: string): FeedbackCommand | null {
	const match = body.match(/(?:^|\s)\/slopshield\s+(\S+)(.*)?/m);
	if (!match) return null;

	const action = match[1].toLowerCase();
	if (!VALID_ACTIONS.has(action)) return null;

	const rest = match[2]?.trim() || null;
	return {
		action: action as FeedbackCommand["action"],
		comment: rest && rest.length > 0 ? rest : null,
	};
}

async function findSlopShieldComment(
	octokit: any,
	owner: string,
	repo: string,
	prNumber: number,
): Promise<{ id: number } | null> {
	const { data: comments } = await octokit.rest.issues.listComments({
		owner,
		repo,
		issue_number: prNumber,
	});

	for (const comment of comments) {
		if (comment.body?.includes("SlopShield Quality Report")) {
			return { id: comment.id };
		}
	}
	return null;
}

export async function handleFeedback(
	octokit: any,
	owner: string,
	repo: string,
	prNumber: number,
	command: FeedbackCommand,
	commentAuthor: string,
): Promise<{ response: string }> {
	const slopComment = await findSlopShieldComment(octokit, owner, repo, prNumber);

	switch (command.action) {
		case "approve": {
			if (slopComment) {
				await octokit.rest.reactions.createForIssueComment({
					owner,
					repo,
					comment_id: slopComment.id,
					content: "+1",
				});
			}
			const response = `Noted! This assessment has been marked as approved by @${commentAuthor}.`;
			await octokit.rest.issues.createComment({
				owner,
				repo,
				issue_number: prNumber,
				body: response,
			});
			return { response };
		}

		case "wrong": {
			if (slopComment) {
				await octokit.rest.reactions.createForIssueComment({
					owner,
					repo,
					comment_id: slopComment.id,
					content: "-1",
				});
			}
			const feedback = command.comment ? ` ${command.comment}` : "";
			const response = `Thanks for the feedback, @${commentAuthor}. This assessment has been flagged as incorrect.${feedback}`;
			await octokit.rest.issues.createComment({
				owner,
				repo,
				issue_number: prNumber,
				body: response,
			});
			return { response };
		}

		case "dismiss": {
			if (slopComment) {
				await octokit.rest.issues.deleteComment({
					owner,
					repo,
					comment_id: slopComment.id,
				});
			}
			const response = `SlopShield report dismissed by @${commentAuthor}.`;
			await octokit.rest.issues.createComment({
				owner,
				repo,
				issue_number: prNumber,
				body: response,
			});
			return { response };
		}

		case "rerun": {
			const response = "Re-running SlopShield analysis...";
			await octokit.rest.issues.createComment({
				owner,
				repo,
				issue_number: prNumber,
				body: response,
			});
			return { response };
		}
	}
}
