const express = require('express')
const SSE = require('express-sse')
const bodyParser = require('body-parser')
const util = require('util')
const { WebClient } = require('@slack/web-api')
const { Readable } = require('stream')
const emoji = require('node-emoji')

const sse = new SSE([])
const slack = new WebClient(process.env.SLACK_BOT_TOKEN)
const app = express()

const quotes = [
	`If this is their idea of Christmas, I _gotta_ be here for New Years'`,
	`I'm your limo driver. Nice bear`,
	`Sorry, man. I used to drive a cab, and, uh, people would expect a little chitchat.`,
	`This _is_ Christmas music!`,
	`So your lady sees you, you run into each other’s arms, the music comes up, and you live happily ever after, right?`,
	`Just remember that when you sign for the tip`,
	`I tell you what. I’m gonna pull in the parking garage, and I’ll wait. You score, you give me a call on the car phone`,
	`Hey, Mac! How’s it goin’ up there?`,
	`You know the number. Use it!`,
	`I’m kickin’ it in the garage`,
	`We got everything in this mug, man. Look at this: CD, CB, TV, telephone, full bar, VHS`,
	`If your friend’s hot to trot, I know a few mama bears we can hook up with`
]

app.use(express.static('client'))
app.use('/common', express.static('common'))

app.get('/events', (req, res, next) => { res.flush = () => {}; next() }, sse.init)

app.get('/image',  async (req, res, next) => {
	const url = req.query.url
	// if(url.host !== 'files.slack.com') {
	// 	return res.sendStatus(400)
	// }

	const image = await fetch(url, {
		headers: {
			'Authorization': `Bearer ${process.env.SLACK_BOT_TOKEN}`
		}
	})

	if(!image.ok) {
		throw new Error(image.statusText)
	}

	res.set('content-type', image.headers.get('content-type'))
	Readable.fromWeb(image.body).pipe(res)
})

let emojiList
async function getEmoji(name) {
	if(!emojiList) {
		emojiList = (await slack.emoji.list()).emoji
	}

	return emojiList[name]
}

async function decorateElement(element) {
	const promises = []

	if(element.elements) {
		promises.push(decorateElements(element.elements))
	}

	switch(element.type) {
		case 'channel':
			promises.push(
				slack.conversations.info({ channel: element.channel_id }).then(({channel}) => element.channel = channel)
			)
			break

		case 'user':
			promises.push(
				slack.users.info({ user: element.user_id }).then(({user}) => element.user = user)
			)
			break

		case 'emoji':
			if(!element.unicode) {
				promises.push(
					getEmoji(element.name).then(url => element.url = url)
				)
			}
			break
	}

	await Promise.all(promises)
}

async function decorateElements(elements) {
	await Promise.all(elements.map(decorateElement))
}

async function decorateBlock(block) {
	if(block.elements) {
		await decorateElements(block.elements)
	}
}

async function decorateBlocks(blocks) {
	await Promise.all(blocks.map(decorateBlock))
}

async function decorateReaction(reaction) {
	const name = reaction.reaction.split('::')[0]
	const unicode = emoji.get(name)
	reaction.emoji = unicode ? {
		name,
		unicode: unicode.codePointAt(0).toString(16)
	} : {
		name,
		url: await getEmoji(name)
	}
}

const processedEvents = new Set()

app.post('/webhook', bodyParser.json(), async (req, res) => {
	console.log({
		event: 'INCOMING_WEBHOOK',
		webhook: req.body
	})
	switch(req.body.type) {
		case `url_verification`: {
			const { challenge } = req.body
			res.send(challenge)
			break
		}

		case `event_callback`: {
			if (processedEvents.has(req.body.event_id)) {
				res.status(201).send()
				return
			}

			switch(req.body.event.type) {
				case `message`: {
					if (req.body.event.blocks || req.body.event.files || req.body.event.attachments) {
						req.body.event.blocks ??= []
						const event = { ...req.body.event }

						const promises = [
							decorateBlocks(req.body.event.blocks),
							slack.users.info({ user: req.body.event.user }).then(({user}) => event.user = user)
						]

						if(req.body.event.parent_user_id) {
							promises.push(
								slack.users.info({ user: req.body.event.parent_user_id }).then(({user}) => event.parent = user)
							)
						}

						if (req.body.event.attachments) {
							promises.push(
								...req.body.event.attachments.map(
									attachment => slack.users.info({ user: attachment.author_id })
										.then(({ user }) => attachment.user = user)
								)
							)
						}

						await Promise.all(promises)

						sse.send(event)
					}

					res.status(201).send()
					break
				}

				case 'reaction_added': {
					const event = { ...req.body.event }
					await decorateReaction(event)

					console.log('WHAT', event)
					sse.send(event)

					break
				}

				case 'reaction_removed': {
					const event = { ...req.body.event }
					sse.send(event)
					break
				}

				case 'app_mention': {
					await slack.chat.postMessage({
						channel: req.body.event.channel,
						text: quotes[Math.floor(Math.random() * quotes.length)],
						as_user: true,
						thread_ts: req.body.event.thread_ts
					})
					res.status(200).send()
					break
				}

				default: {
					console.log({
						event: 'UNKNOWN_EVENT',
						data: req.body.event
					})
					res.status(401).send()
				}
			}

			processedEvents.add(req.body.event_id)

			break
		}

		default: {
			console.log({
				event: 'UNKNOWN_WEBHOOK',
				data: req.body
			})
			res.status(201).send()
		}
	}
})

const port = process.env.PORT || 3030

app.listen(port, () => console.log(`listening on http://localhost:${port}`))
