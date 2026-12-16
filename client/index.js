import 'https://esm.sh/preact/debug'
import { h, render } from 'https://esm.sh/preact'
import { useState, useEffect, useErrorBoundary, useRef, useLayoutEffect } from 'https://esm.sh/preact/hooks'
import htm from 'https://esm.sh/htm'
import ReconnectingEventSource from 'https://esm.sh/reconnecting-eventsource'

const html = htm.bind(h)

const source = new ReconnectingEventSource('/events')

const Text = ({ url, style = {}, text }) => {
	const wrappers = [
		style.bold && 'b',
		style.italic && 'i',
		style.strike && 's',
		style.code && 'code',
		url && (({ children }) => html`<a href=${url}>${children}</a>`)
	].filter(Boolean)

	if(!text && url) {
		const parsed = new URL(url)
		return html`<a href=${url} class="external-link">${parsed.hostname} ⎋</a>`
	}

	const lines = text.split('\n')
	const interspersed = lines.flatMap(line => [line, html`<br />`]).slice(0, -1)

	return wrappers.reduce(
		(wrapped, wrapper) => html`<${wrapper}>${wrapped}<//>`,
		interspersed
	)
}

const Fallback = props => {
	console.warn('using fallback', props)
	return null
}
const Element = ({ element }) => (elements[element.type] || Fallback)(element)
const Elements = ({ elements }) => elements.map((element, i) => html`<${Element} element=${element} key=${i} />`)

const elements = {
	rich_text_section: Elements,
	rich_text_list: ({ elements, style }) => html`<${style === 'ordered' ? 'ol' : 'ul'}>${Elements({elements}).map(element => html`<li>${element}</li>`)}<//>`,
	rich_text_preformatted: ({ elements }) => html`<code><pre><${Elements} elements=${elements} /></pre></code>`,
	text: Text,
	link: Text,
	user: ({ user, ...props }) => html`<${User} user=${user} mention />`,
	channel: ({ channel, ...props }) => `#${channel.name}`,
	emoji: ({ unicode, url, name }) => unicode
		? unicode.split('-').map(codepoint => String.fromCodePoint(parseInt(codepoint, 16))).join('')
		: html`<img class="emoji" alt=${name} src=${url} />`
}

const blocks = {
	rich_text: Elements
}

const Block = ({ block }) => (blocks[block.type] || Fallback)(block)
const Blocks = ({ blocks }) => {
	return blocks.map(block => html`<${Block} block=${block} key=${block.id} />`)
}

const User = ({ user, mention = false }) => html`
	<span class="user" style="--color: #${user.color}">
		${mention ? '@' : html`<img src=${user.profile.image_32} alt=${user.real_name} />`}
		${user.real_name}
	</span>
`

const Image = ({ thumb_360, thumb_360_h: height, thumb_360_w: width, title }) => {
	if(!thumb_360) return null

	const aspect =  height / width
	const newHeight = 60
	const newWidth = newHeight / aspect

	return html`
		<img src=${`/image?url=${encodeURIComponent(thumb_360)}`} alt=${title} class="image" width=${newWidth} height=${newHeight} />`
}

const Attachments = ({ attachments }) => html`
	<div class="attachments">
		${attachments.map(attachment => html`<${Message} ...${attachment} />`)}
	</div>
`

const Images = ({ files }) => html`
	<div class="images">
		${files.map(file => html`<${Image} ...${file} />`)}
	</div>
`

const Reactions = ({ reactions }) => html`
	<div class="reactions">
		${Object.values(reactions).map(
	({ emoji, count }) => html`<span class="reaction">
				<${elements.emoji} ...${emoji} />
				<span class="count">${count}</span>
			</span>`
)}
	</div>
`

const Message = ({ user, parent, text, blocks, files, attachments, reactions }) => {
	return html`
		<span className="message">
			<${User} user=${user} />${' '}
			${parent ? html`➥<${User} user=${parent} mention />` : null}${' '}
			<${Blocks} blocks=${blocks} />
			${attachments && html`<${Attachments} attachments=${attachments} />`}
			${files && html`<${Images} files=${files} />`}
			${reactions && html`<${Reactions} reactions=${reactions} />`}
		</span>
	`
}

const MessageList = ({ messages }) => html`
	<ul class="message-list">
		${messages.map(({ ts, ...message }) => html`
			<li key=${ts}><${Message} ...${message} /></li>
		`)}
	</ul>
`

function App () {
	const [messages, setMessages] = useState(localStorage.argyle ? JSON.parse(localStorage.argyle) : [])
	const [ error, resetError ] = useErrorBoundary()

	if(error) {
		console.error(error)
		resetError()
	}

	useEffect(() => {
		localStorage.argyle = JSON.stringify(messages)
	}, [messages])

	useEffect(() => {
		function listen(serverEvent) {
			try {
				const event = JSON.parse(serverEvent.data)

				switch (event.type) {
					case 'message': {
						setMessages(messages => [...messages, event].slice(-20))
						break;
					}

					case 'reaction_added': {
						setMessages(messages => {
							const message = messages.find(m => m.ts === event.item.ts)
							if (!message) return messages

							message.reactions = {
								...(message.reactions ?? {}),
								[event.reaction]: {
									...(message.reactions?.[event.reaction] ?? {}),
									emoji: event.emoji,
									count: (message.reactions?.[event.reaction]?.count ?? 0) + 1
								}
							}

							return [...messages]
						})

						break
					}

					case 'reaction_removed': {
						setMessages(messages => {
							const message = messages.find(m => m.ts === event.item.ts)
							if (!message) return messages

							message.reactions = {
								...(message.reactions ?? {}),
								[event.reaction]: {
									...(message.reactions?.[event.reaction] ?? {}),
									count: (message.reactions?.[event.reaction]?.count ?? 0) - 1
								}
							}

							if (!message.reactions[event.reaction].count) {
								delete message.reactions[event.reaction]
							}

							return [...messages]
						})

						break
					}
				}
			} catch {}
		}

		source.addEventListener('message', listen)

		return () => {
			source.removeEventListener('message', listen)
		}
	}, [])

	return html`
		<${MessageList} messages=${messages} />
	`
}

render(html`<${App} />`, document.querySelector('main'))
