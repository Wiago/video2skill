# MCP no Windows — Playwright MCP oficial

## Arquitetura (processos separados)

| Componente | O que é | Como roda |
|---|---|---|
| **Ollama** | Servidor de modelos locais (HTTP) | `http://localhost:11434` — **não é MCP** |
| **Playwright MCP** | Servidor MCP oficial da Microsoft (`@playwright/mcp`) | Processo stdio iniciado pelo cliente MCP (OpenCode, Claude Desktop…) via `npx` |
| **Backend Video2Skill** | API local do Video2Skill | `node backend/dist/server.js` na porta 3000 |
| **Agente executor** | Lê o `SKILL.md`, usa as ferramentas MCP (ou o runner embutido) | Interpreta parâmetros e executa via navegador |

O Video2Skill **não** embute o MCP como biblioteca: ele gera Skills (SKILL.md + scripts Playwright) e executa via runner próprio. Para agentes externos compatíveis com MCP, conecte o Playwright MCP diretamente no cliente.

## Conectar o Playwright MCP

Copie `config/mcp.example.json` para a configuração do seu cliente:

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["@playwright/mcp@latest"]
    }
  }
}
```

- **OpenCode:** adicione o bloco `mcp` equivalente no `opencode.json` do projeto (comando `npx @playwright/mcp@latest`).
- **Claude Desktop:** cole em `%APPDATA%\Claude\claude_desktop_config.json` e reinicie o app.
- **Windows:** se `npx` falhar por ExecutionPolicy do PowerShell, use `npx.cmd` no campo `command`.

Teste rápido: `npx @playwright/mcp@latest --help` deve responder sem instalar nada global.

## Segurança

- MCP roda **localmente**, sem conta nem API paga.
- Nunca exponha senhas/cookies/tokens em prompts ou nas Skills geradas — o Video2Skill remove valores de campos de senha das gravações.
- Ações irreversíveis continuam exigindo confirmação humana no runner do Video2Skill e devem seguir o mesmo cuidado em agentes MCP.
