import XCTest

final class StatementFlow: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "com.nitida.finance")

  override func setUp() {
    super.setUp()
    continueAfterFailure = false
  }

  private func capture(_ name: String) {
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  private func tap(_ name: String, scrolling: Bool = false) {
    let button = app.buttons[name].firstMatch
    if scrolling {
      for _ in 0..<7 where !button.isHittable { app.swipeUp() }
    }
    XCTAssertTrue(button.waitForExistence(timeout: 15), name)
    button.tap()
  }

  func testDemoImportAndReopen() {
    app.launch()
    tap("Importar extrato fictício")
    XCTAssertTrue(app.staticTexts["Revisar extrato"].waitForExistence(timeout: 10))
    tap("Confirmar importação (8)", scrolling: true)
    let expense = app.buttons.containing(NSPredicate(format: "label BEGINSWITH %@", "Despesas")).firstMatch
    let expectedTotal = NSPredicate(format: "exists == true AND label CONTAINS %@", "324,90")
    expectation(for: expectedTotal, evaluatedWith: expense)
    waitForExpectations(timeout: 15)
    capture("Visao-geral")
    expense.tap()
    XCTAssertTrue(app.staticTexts["Despesas do período"].waitForExistence(timeout: 10))
    for id in ["entry-3", "entry-4"] {
      let row = app.descendants(matching: .any).matching(identifier: id).firstMatch
      XCTAssertTrue(row.exists, id)
      XCTAssertTrue(row.staticTexts["Café da Praça"].firstMatch.exists, id)
    }
    capture("Despesas-do-periodo")
    app.terminate()
    app.launch()
    expectation(for: expectedTotal, evaluatedWith: expense)
    waitForExpectations(timeout: 15)
    tap("Importar extrato fictício")
    XCTAssertTrue(app.staticTexts["Este arquivo já foi importado nesta conta."].waitForExistence(timeout: 10))
  }

  func testSimulatedConsentRevocation() {
    app.launch()
    let accounts = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Contas")).firstMatch
    XCTAssertTrue(accounts.waitForExistence(timeout: 15))
    accounts.tap()
    tap("Open Finance simulado")
    tap("Banco Ipê (fictício)")
    tap("Autorizar simulação", scrolling: true)
    tap("Atualizar dados simulados", scrolling: true)
    XCTAssertTrue(app.staticTexts["Dados fictícios atualizados na demonstração."].waitForExistence(timeout: 10))
    tap("Revogar autorização simulada", scrolling: true)
    app.alerts.buttons["Revogar"].tap()
    let disabled = NSPredicate(format: "exists == true AND enabled == false")
    expectation(for: disabled, evaluatedWith: app.buttons["Atualizar dados simulados"].firstMatch)
    waitForExpectations(timeout: 10)
    capture("Open-Finance-revogado")
  }
}
