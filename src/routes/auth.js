const express = require('express');
const { Issuer, generators } = require('openid-client'); //Configs for oauth. 

const router = express.Router(); //Declare that this file is a router. 

//env injections
const OIDC_ISSUER = process.env.OIDC_ISSUER ? process.env.OIDC_ISSUER.trim() : null;const OIDC_CLIENT_ID = process.env.OIDC_CLIENT_ID;
const OIDC_CLIENT_SECRET = process.env.OIDC_CLIENT_SECRET;
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const allowedEmailsString = process.env.ALLOWED_EMAILS || '';
const allowedEmails = allowedEmailsString.split(';')
                      .map(email => email.trim().toLowerCase())
                      .filter(email => email.length > 0);


//Store oidc client; we fetch discovery document only one time. 
let oidcClient = null;

async function getClient() {
    if (oidcClient) return oidcClient;
    const issuer = await Issuer.discover(OIDC_ISSUER);
    oidcClient = new issuer.Client({
        client_id: OIDC_CLIENT_ID,
        client_secret: OIDC_CLIENT_SECRET,
        redirect_uris: [`${BASE_URL}/api/auth/callback`],
        response_types: ['code']
    });
    return oidcClient;
}

//Login route; goes to login.murraystate.edu
router.get('/login', async(req, res) => {
    try{
        const client = await getClient();
        const code_verifier = generators.codeVerifier();
        const code_challenge = generators.codeChallenge(code_verifier);
        const state = generators.state(); 

        //Write PKCE to programme text and save state for verification when server returns. 
        req.session.oauth_state = state;
        req.session.oauth_code_verifier = code_verifier;

        const authUrl = client.authorizationUrl({
        scope: 'openid email profile', 
        state: state,
        code_challenge,
        code_challenge_method: 'S256',
   });

        res.redirect(authUrl);
    } catch(err) {
        console.error('OAuth Login error:', err);
        res.status(500).json({ error: 'Failed to initiate login' });
    }
   
});

//Callback; redirect here after login success
router.get('/callback', async(req, res) => {
    try{
        const client = await getClient();
        const params = client.callbackParams(req);

        //Quickly verify state to prevent csrf. 
        if(params.state !== req.session.oauth_state) {
            throw new Error('Invalid state parameter');
        }

        const tokenSet = await client.callback(`${BASE_URL}/api/auth/callback`, params, {state:req.session.oauth_state, code_verifier: req.session.oauth_code_verifier});

        //Get user data from token. 
        const userinfo = await client.userinfo(tokenSet);

        //Check if domain is valid. Throw error if not. 
        if (!userinfo.email || !allowedEmails.includes(userinfo.email.toLowerCase())) {
            return res.status(403).send(`
                <h1>Access Denied</h1>
                <p>You must use a valid @murraystate.edu email address to access this application. (Not on whitelist).</p>
                <a href="/login.html">Return to Login</a>
            `);
        }

        //We'll use email as uid for session. 
        if(!userinfo.email) {
            throw new Error('OAuth provided did not return an email address');
        }

        //Now we'll write the unique id to our existing session variable. 
        await new Promise((resolve, reject) => {
            req.session.regenerate((err) => {
                if (err) reject(err);
                else resolve();
            });
        });
        req.session.userId = userinfo.email;

        await new Promise((resolve, reject) => {
            req.session.save((err) => {
                if (err) reject(err);
                else resolve();
            });
        });

        //Go back to ERAT frontend. 
        res.redirect('/index.html');
    } catch(err){console.error('OAuth Callback Error;', err); res.status(500).json({ error: 'Authentication Failed (server error)' });}
});

//Check who is currently logged in
router.get('/me', (req, res) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Authentication required' });
    }
    // req.session.userId is the email from OIDC
    res.json({ user: { email: req.session.userId } });
});

//Log out
router.get('/logout', (req, res) => {
    req.session.destroy((err) => {

        if(err) {
            console.error('Logout Error', err);
            return res.status(500).json({ error: 'Failed to log out'});
        }

        res.clearCookie('connect.sid');
        res.redirect('/login.html');
    });
});

module.exports = router;