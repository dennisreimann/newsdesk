<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" encoding="UTF-8"/>
  <xsl:template match="/">
    <html lang="de">
      <head>
        <title>NewsDesk Feed</title>
        <style>body{font-family:system-ui,sans-serif;max-width:680px;margin:2rem auto;padding:0 1rem;background:#080b12;color:#eef1f7}a{color:#f7a600}</style>
      </head>
      <body>
        <h1>NewsDesk Feed</h1>
        <p>Dies ist ein RSS-Feed. Füge die URL in deinen Feed-Reader ein.</p>
        <ul>
          <xsl:for-each select="rss/channel/item">
            <li>
              <a><xsl:attribute name="href"><xsl:value-of select="link"/></xsl:attribute><xsl:value-of select="title"/></a>
            </li>
          </xsl:for-each>
        </ul>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
