Updates needed for this ai-agents-dashboard.
I want the functionality to be in-lined with my day-to-day work process. I am working mainly with 3 or more client who are shopify agencies. For the 4 companies, I have different set of technologies, platforms, tools, and different code approach. I want to make this dashboard to automatically distribute the tasks between the agents, and give me flexibility to manually assign tasks to specific agents, and edit some brief and other things on demand.
- It will be mainly using the 4 claude profiles that I created locally, "claude-bedfordlane", "claude-thatworks", "claude-superco", and "claude-personal". Although, I want the dashboard to have a capability for me to add claude profiles, and can configure the MCPs to be connected on each. For example, "claude-thatworks" has it's own figma mcp, git account, shopify mcp, clickup mcp while the "claude-superco" has jira mcp, slack, shopify mcp, figma mcp and so on.
- Add a capability to add projects directory folder where I can add local folders from my machine where the agent should work on and review the codes if he is a dev, or a QA. This should be remembered by the agent or the app so that whenever running through the tasks from clickup or Jira, the agent would know which directory it should work on when a tasks need to be coded, or checked locally.
- Add capability of simultaneous shopify cli theme dev instance so that the different devs for each of the profiles can preview, and qa their tasks in the browser simultaneously. Is that possible?
- The dashboard will still use the local machine mainly for running claude code in terminal, do the dev tasks that will come from clickup, jira, or slack messages from clients. The dashboard will mainly be just for monitoring, and centralization to control the agents manually or automatically. I want the dashboard to also have input capability if ever I need to add additional info or context per agent on the specific tasks that they are working on.
- Add a ticket management system wherein I can see all tickets from all of the 3 or more agencies that I connect in 1 place, see it's status, progress, and which agent is working with it.
- Future upgrades, can this be hosted in web but will still utilize the user's local machine for the files, and claude profiles? How can we make this be used by multiple users.



- Yes, never push to main, or live theme, always branch out new tasks / features from the recent main branch. Or if there is an existing branch already, commit in that branch. See the claude-bedfordlane skills "/start-task",  and other skills for more context of the flow. I want the dashboard to utilize the skills in my different claude profiles too. Pushing to remote will always be done by human (me) unless I approve or instruct the agent or dev to push to remote, and create PR.

-Yes ticket status to be updated depends on the workflow per each agency. I need to have a place where I can set this up or maybe, I can outline it in the rules md file for each profile.

- checking / getting tickets in can be done 1 at a time per each task from the different agency profiles.

- Per-project conventions. I have claude skill built on each claude profile to update the documents per project under that agency. So follow that skill "/theme-approach" and "/theme-catalogue" for claude-bedfordlane

- For the Slack, I just need this to check if there will be changes in the priority or ticket links sent through slack but not the absolute truth on which ticket to be actioned.

- Audit trail is nice, and time is also nice to have per ticket. Maybe we can have a feature of generating reports of how many hours or minutes did the task run, which agent, and each time consumed should be broken down.


*** Claude Questions ***

Profiles

How are claude-thatworks and the others set up? Shell aliases using CLAUDE_CONFIG_DIR=~/.claude-xxx? Can I read your ~/.zshrc and those folders to detect them? (I'll only read, not change anything.)
Should the dashboard own each profile's MCP config (write to it), or only read and display what's there, with editing as an option?
Is each profile logged into a Claude subscription, or using an API key?

Agents and distribution

Should every profile have the full set of roles (a ThatWorks Dev, a SuperCo Dev, and so on)? Or is a profile just "whose account and tools to use", with roles shared across agencies?
How independent should automatic runs be?
(a) auto-assign only, and you click Run,
(b) auto-run up to a draft branch, then wait for your review,
(c) fully autonomous, including pushing a PR.
What makes a ticket "mine"? Assigned to you in ClickUp or Jira, a particular status, or a tag?

Projects

Is it one repo per store, or monorepos with several themes? Are there apps or extensions as well as themes?
How should a ticket map to a project? A ClickUp list or Jira project → repo mapping, or something more detailed (labels, components)?

QA

What should Quinn actually do? Review the code diff only, or also open the preview in a browser and check it visually (Playwright or Chrome MCP)?

Scope and order

Is the order above right, or do you want the ticket hub (Phase 2) before agent runs, so you get visibility first?
Should I keep the current kanban and the 5 roles, or is the ticket hub replacing the board?
Is hosting and multi-user a real near-term goal (that decides how much auth and separation to build in now), or a "someday"?

Once you've answered these, I'll write the final plan to a file in the repo and start on Phase 0.

Answers for the questions.
yes read it so you can have more context, especially what's existing in skills etc.
yes if possible. If not, user (me) will connect it manually, and dashboard should notify me if I need to reconnect any
 logged into a claude subscription if possible, as the API key route might be more expensive? Or correct me if I am wrong.
Yes please, full set and in the future if I can disable or add more roles? Depending on the process for each.
Let's do option B. up to draft branch, but no pushing to remote. But already QAd by a QA agent too.
Yes assigned to me in clickup or in Jira, and might have a status of "dev" or "in progress", "to do" , or "open". But can I edit this maybe in an md file or rules file? so I can outline the process for each profile.
One repo per store. These are usually shopify store themes, but sometimes there are tasks that are apps or extensions but also in a separate repo.
I will indicate if a ticket is mapped to a project, most likely indicated in the initial brief. Most likely, if it is a project, it runs for some time, and will become a retainer after the build.
Quinn or anyone who is a QA role, will review the figma designs against the preview or code done by the dev. It should match the figma for desktop, and mobile including any functionalities / requirements i.e: carousel feature, click animations, hover states, form submission, etc. Chrome MCP can be used.
WE can have ticket hub yes! 100% agreed.
Maybe we can have it as tab or page, where the is a view of which tickets are in, can be filtered by status, user, or AI role who is handling which one.
Let's plan this separately. Let's do the individual user (me) for now.