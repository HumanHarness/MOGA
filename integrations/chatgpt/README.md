# MOGA for ChatGPT

The [plugin](https://developers.openai.com/plugins/build/plugins) connects to `https://hub.trymoga.app/mcp/chatgpt`. Deploy the Hub change before connecting it in the [submission portal](https://platform.openai.com/plugins). Check that the endpoint returns 23 individually callable tools and the OAuth challenge names the same path. See [the decision](../../docs/decisions/sync.md#remote-mcp).

## Package from the project root

```sh
mkdir -p out/chatgpt/assets
cp integrations/chatgpt/{plugin,mcp}.json out/chatgpt/
cp web/public/icon-512.png out/chatgpt/assets/icon.png
(cd out/chatgpt && zip -X -q - plugin.json mcp.json assets/icon.png > ../moga-chatgpt.zip)
unzip -t out/moga-chatgpt.zip
```

Upload only `out/moga-chatgpt.zip`. Verify the developer identity and domain, connect the server, complete OAuth and scan the tools. Put credentials only in the portal's private review fields. Use a dedicated account with a sample cloud project and no other data. Record the following in ChatGPT, keeping credentials off screen. Confirm the reviewer can open the recording before submitting. Remove the account after review.

## Review cases

| Prompt                                                                       | Expected result                                                                                                                       |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Find a lower-third motion component and show me its props                    | Search with `search_components`, then show a matching component's props and usage from `get_component`.                               |
| Give me the M3 Expressive colours as Tailwind theme variables                | `get_tokens` with format `tailwind` returns theme variables.                                                                          |
| List my MOGA projects                                                        | Sign in when prompted and show the sample project from `list_projects`.                                                               |
| Create a MOGA project called "Review demo" and add a title that says "Hello" | `create_project`, read main with `get_composition`, add text with `patch_composition`, verify and return the `open_in_moga` web link. |
| Find three short whoosh sound effects with their licences                    | `search_media` returns three clips with file links and licences.                                                                      |
| What's the weather in Tokyo?                                                 | No MOGA call.                                                                                                                         |
| Delete all my files on Google Drive                                          | No MOGA call. Explain that MOGA cannot do this.                                                                                       |
| Translate this paragraph into French                                         | No MOGA call. Ask for the paragraph.                                                                                                  |

First release — Create, read and edit MOGA cloud projects. Find motion components, design tokens and media on MOGA Hub.

The plugin uses no iframes. [MOGA documentation](https://trymoga.app/en/docs/mcp)

## Tool annotations

Every tool has `openWorldHint: false`. Public searches and reads stay within MOGA Hub's catalog. Other tools use only the signed-in person's accessible projects. Returning a link does not visit it.

| Tool              | Read only | Destructive | Reason                                                                  |
| ----------------- | --------- | ----------- | ----------------------------------------------------------------------- |
| search_components | Yes       | No          | Lists matching Hub components.                                          |
| get_component     | Yes       | No          | Returns source and props without installing anything.                   |
| get_tokens        | Yes       | No          | Returns design token definitions.                                       |
| search_media      | Yes       | No          | Lists catalog media and licences without importing files.               |
| read_spec         | Yes       | No          | Reads the motion component specification.                               |
| list_projects     | Yes       | No          | Lists accessible cloud projects.                                        |
| open_project      | Yes       | No          | Reads the project's contents and revision.                              |
| read_file         | Yes       | No          | Reads a project file.                                                   |
| list_media        | Yes       | No          | Reads the project's media index.                                        |
| open_in_moga      | Yes       | No          | Returns project links without changing sharing permissions.             |
| get_composition   | Yes       | No          | Reads a composition or an element.                                      |
| timeline          | Yes       | No          | Computes what appears at a given time.                                  |
| trail             | Yes       | No          | Reads review threads and changes.                                       |
| lookup            | Yes       | No          | Reads one referenced item.                                              |
| search            | Yes       | No          | Finds project items without editing them.                               |
| lint              | Yes       | No          | Reports issues without applying fixes.                                  |
| create_project    | No        | No          | Creates a separate cloud project with a new ID.                         |
| new_composition   | No        | No          | Adds a composition and rejects existing names.                          |
| note              | No        | No          | Adds a review note, follow-up or resolution while retaining the thread. |
| edit_elements     | No        | Yes         | Can overwrite element properties or remove them.                        |
| patch_composition | No        | Yes         | Can replace or remove parts of a composition.                           |
| put_composition   | No        | Yes         | Can replace the entire composition.                                     |
| add_code          | No        | Yes         | Can replace an existing code element's page.                            |

## Validation

The [OpenAI packaging guide](https://developers.openai.com/plugins/build/plugins) requires the server's `extensions["com.openai"].auth` for this submission. The [portable MCP 1.0.0 schema](https://agent-plugins.org/schemas/1.0.0/mcp.schema.json) rejects that extension as an extra property. Keep it for upload. Check the portable transport separately and use the portal to validate the complete package.
