const form = document.getElementById('chat-form');
const input = document.getElementById('prompt-input');
const chatContainer = document.getElementById('chat-container');

// Set up quick action chip buttons
document.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', () => {
        const promptText = chip.getAttribute('data-prompt');
        if (promptText) {
            input.value = promptText;
            form.dispatchEvent(new Event('submit'));
        }
    });
});

function parseMarkdown(text) {
    if (!text) return '';
    
    // Highlight verdicts & severity
    let formatted = text
        .replace(/TRUE POSITIVE/gi, '<span class="badge verdict-tp">TRUE POSITIVE</span>')
        .replace(/FALSE POSITIVE/gi, '<span class="badge verdict-fp">FALSE POSITIVE</span>')
        .replace(/SUSPICIOUS/gi, '<span class="badge verdict-susp">SUSPICIOUS</span>')
        .replace(/CRITICAL/gi, '<span class="badge sev-critical">CRITICAL</span>')
        .replace(/HIGH/gi, '<span class="badge sev-high">HIGH</span>')
        .replace(/MEDIUM/gi, '<span class="badge sev-medium">MEDIUM</span>')
        .replace(/LOW/gi, '<span class="badge sev-low">LOW</span>');

    // Code blocks
    formatted = formatted.replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>');
    // Inline code
    formatted = formatted.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Headers
    formatted = formatted
        .replace(/^### (.*$)/gim, '<h3>$1</h3>')
        .replace(/^## (.*$)/gim, '<h2>$1</h2>')
        .replace(/^# (.*$)/gim, '<h1>$1</h1>');
    
    // Bold & Italics
    formatted = formatted
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // Simple Table Parser
    const lines = formatted.split('\n');
    let inTable = false;
    let tableHtml = '<div class="table-responsive"><table>';
    let processedLines = [];

    for (let i = 0; i < lines.length; i++) {
        let line = lines[i].trim();
        if (line.startsWith('|') && line.endsWith('|')) {
            if (line.includes('---')) continue; // Skip table header separator
            
            const cols = line.split('|').slice(1, -1).map(c => c.trim());
            if (!inTable) {
                inTable = true;
                tableHtml += '<thead><tr>' + cols.map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>';
            } else {
                tableHtml += '<tr>' + cols.map(c => `<td>${c}</td>`).join('') + '</tr>';
            }
        } else {
            if (inTable) {
                inTable = false;
                tableHtml += '</tbody></table></div>';
                processedLines.push(tableHtml);
                tableHtml = '<div class="table-responsive"><table>';
            }
            processedLines.push(line);
        }
    }
    if (inTable) {
        tableHtml += '</tbody></table></div>';
        processedLines.push(tableHtml);
    }

    let html = processedLines.join('\n')
        .replace(/\n\n/g, '</p><p>')
        .replace(/\n/g, '<br>');

    return `<div class="markdown-body"><p>${html}</p></div>`;
}

function appendMessage(role, text, toolCalls = []) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${role}`;
    
    let toolsHtml = toolCalls.map(tc => `<div class="tool-call"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg> Executed Splunk MCP Tool: ${tc.name}</div>`).join('');
    
    msgDiv.innerHTML = `
        <div class="avatar">${role === 'user' ? 'U' : 'AI'}</div>
        <div class="content">
            ${toolsHtml}
            ${parseMarkdown(text)}
        </div>
    `;
    chatContainer.appendChild(msgDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

function showTyping() {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message system typing`;
    msgDiv.id = 'typing';
    msgDiv.innerHTML = `<div class="avatar">AI</div><div class="content"><div class="typing-indicator"><span></span><span></span><span></span></div></div>`;
    chatContainer.appendChild(msgDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

function removeTyping() {
    const typing = document.getElementById('typing');
    if (typing) typing.remove();
}

form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const prompt = input.value.trim();
    if (!prompt) return;

    appendMessage('user', prompt);
    input.value = '';
    showTyping();

    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt })
        });
        
        const data = await response.json();
        removeTyping();
        
        if (data.error) {
            appendMessage('system', `Error: ${data.error}`);
        } else {
            appendMessage('system', data.response, data.tools);
        }
    } catch (err) {
        removeTyping();
        appendMessage('system', `Connection error: ${err.message}`);
    }
});
